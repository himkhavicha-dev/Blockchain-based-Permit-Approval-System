(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-PERMIT-NOT-FOUND u101)
(define-constant ERR-INSUFFICIENT-PAYMENT u102)
(define-constant ERR-INVALID-CURRENCY u103)
(define-constant ERR-INVALID-AMOUNT u104)
(define-constant ERR-FEE-NOT-SET u105)
(define-constant ERR-ALREADY-PAID u106)
(define-constant ERR-REFUND-FAILED u107)
(define-constant ERR-INVALID-STATE u108)
(define-constant ERR-AUTHORITY-NOT-SET u109)
(define-constant ERR-PAYMENT-LOCKED u114)

(define-data-var authority-principal (optional principal) none)
(define-data-var payment-grace-period uint u100)
(define-data-var payment-deadline-blocks uint u1000)

(define-map permit-fees
  uint
  {
    amount: uint,
    currency: (string-utf8 20),
    paid: bool,
    payer: principal,
    expires-in: uint,
    locked: bool,
    payment-method: (string-utf8 20)
  }
)

(define-map permit-refunds
  uint
  {
    amount: uint,
    reason: (string-utf8 100),
    refunded-by: principal
  }
)

(define-read-only (get-permit-fee (permit-id uint))
  (map-get? permit-fees permit-id)
)

(define-read-only (get-permit-refund (permit-id uint))
  (map-get? permit-refunds permit-id)
)

(define-read-only (get-authority)
  (var-get authority-principal)
)

(define-read-only (get-grace-period)
  (var-get payment-grace-period)
)

(define-read-only (get-deadline-blocks)
  (var-get payment-deadline-blocks)
)

(define-private (validate-authority)
  (let ((auth (var-get authority-principal)))
    (asserts! (is-some auth) (err ERR-AUTHORITY-NOT-SET))
    (asserts! (is-eq tx-sender (unwrap! auth (err ERR-NOT-AUTHORIZED))) (err ERR-NOT-AUTHORIZED))
    (ok true)
  )
)

(define-private (validate-currency (cur (string-utf8 20)))
  (if (or (is-eq cur u"STX") (is-eq cur u"USD"))
      (ok true)
      (err ERR-INVALID-CURRENCY))
)

(define-private (validate-amount (amt uint))
  (if (> amt u0)
      (ok true)
      (err ERR-INVALID-AMOUNT))
)

(define-private (validate-payment-method (method (string-utf8 20)))
  (if (or (is-eq method u"STX") (is-eq method u"TOKEN"))
      (ok true)
      (err ERR-INVALID-CURRENCY))
)

(define-public (set-authority (new-auth principal))
  (begin
    (asserts! (is-none (var-get authority-principal)) (err ERR-NOT-AUTHORIZED))
    (var-set authority-principal (some new-auth))
    (ok true)
  )
)

(define-public (set-payment-config (grace-period uint) (deadline-blocks uint))
  (begin
    (try! (validate-authority))
    (asserts! (and (> grace-period u0) (<= grace-period u1000)) (err ERR-INVALID-AMOUNT))
    (asserts! (and (> deadline-blocks u10) (<= deadline-blocks u5000)) (err ERR-INVALID-AMOUNT))
    (var-set payment-grace-period grace-period)
    (var-set payment-deadline-blocks deadline-blocks)
    (ok true)
  )
)

(define-public (record-fee
  (permit-id uint)
  (amount uint)
  (currency (string-utf8 20))
  (payment-method (string-utf8 20))
  (expires-in uint)
)
  (begin
    (try! (validate-authority))
    (try! (validate-amount amount))
    (try! (validate-currency currency))
    (try! (validate-payment-method payment-method))
    (asserts! (and (> expires-in u10) (<= expires-in u10000)) (err ERR-INVALID-AMOUNT))
    (asserts! (is-none (map-get? permit-fees permit-id)) (err ERR-ALREADY-PAID))
    (map-set permit-fees permit-id
      {
        amount: amount,
        currency: currency,
        paid: false,
        payer: tx-sender,
        expires-in: expires-in,
        locked: false,
        payment-method: payment-method
      }
    )
    (print { event: u"fee-recorded", permit-id: permit-id, amount: amount, currency: currency, expires-in: expires-in })
    (ok true)
  )
)

(define-public (lock-payment (permit-id uint))
  (let ((fee-entry (map-get? permit-fees permit-id)))
    (match fee-entry
      fee
      (begin
        (try! (validate-authority))
        (asserts! (get paid fee) (err ERR-INVALID-STATE))
        (map-set permit-fees permit-id (merge fee { locked: true }))
        (print { event: u"payment-locked", permit-id: permit-id })
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)

(define-public (unlock-payment (permit-id uint))
  (let ((fee-entry (map-get? permit-fees permit-id)))
    (match fee-entry
      fee
      (begin
        (try! (validate-authority))
        (asserts! (get locked fee) (err ERR-INVALID-STATE))
        (map-set permit-fees permit-id (merge fee { locked: false }))
        (print { event: u"payment-unlocked", permit-id: permit-id })
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)

(define-public (refund-permit (permit-id uint) (reason (string-utf8 100)))
  (let ((fee-entry (map-get? permit-fees permit-id)))
    (match fee-entry
      fee
      (begin
        (try! (validate-authority))
        (asserts! (get paid fee) (err ERR-INVALID-STATE))
        (asserts! (get locked fee) (err ERR-REFUND-FAILED))
        (let ((refund-amount (get amount fee)))
          (try! (stx-transfer? refund-amount (unwrap! (var-get authority-principal) (err ERR-AUTHORITY-NOT-SET)) (get payer fee)))
          (map-set permit-fees permit-id (merge fee { paid: false, locked: false }))
          (map-set permit-refunds permit-id
            {
              amount: refund-amount,
              reason: reason,
              refunded-by: tx-sender
            }
          )
          (print { event: u"refund-issued", permit-id: permit-id, amount: refund-amount, reason: reason })
          (ok true)
        )
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)

(define-public (get-payment-status (permit-id uint))
  (match (map-get? permit-fees permit-id)
    fee (ok {
      paid: (get paid fee),
      amount: (get amount fee),
      currency: (get currency fee),
      payer: (get payer fee),
      expires-in: (get expires-in fee),
      locked: (get locked fee),
      payment-method: (get payment-method fee)
    })
    (err ERR-FEE-NOT-SET)
  )
)

(define-public (is-paid (permit-id uint))
  (match (map-get? permit-fees permit-id)
    fee (ok (get paid fee))
    (err ERR-FEE-NOT-SET)
  )
)