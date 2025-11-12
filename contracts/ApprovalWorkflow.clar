(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PERMIT-TYPE u101)
(define-constant ERR-INVALID-APPLICANT u102)
(define-constant ERR-INVALID-DETAILS u103)
(define-constant ERR-INVALID-FEE u104)
(define-constant ERR-INVALID-INSPECTION u105)
(define-constant ERR-PERMIT-ALREADY-EXISTS u106)
(define-constant ERR-PERMIT-NOT-FOUND u107)
(define-constant ERR-INVALID-STATE u108)
(define-constant ERR-INSPECTION-NOT-SCHEDULED u109)
(define-constant ERR-FEE-NOT-PAID u110)
(define-constant ERR-INVALID-APPROVAL u111)
(define-constant ERR-INVALID-REJECTION u112)
(define-constant ERR-MAX-PERMITS-EXCEEDED u113)
(define-constant ERR-INVALID-LOCATION u114)
(define-constant ERR-INVALID-DURATION u115)
(define-constant ERR-INVALID-COMPLEXITY u116)
(define-constant ERR-INVALID-INSPECTOR u117)
(define-constant ERR-INVALID-EVIDENCE u118)
(define-constant ERR-INVALID-UPDATE u119)
(define-constant ERR-AUTHORITY-NOT-SET u120)
(define-constant ERR-INVALID-STATUS u122)
(define-constant ERR-INVALID-CURRENCY u123)
(define-constant ERR-INVALID-AMOUNT u124)
(define-data-var next-permit-id uint u0)
(define-data-var max-permits uint u10000)
(define-data-var authority-principal (optional principal) none)
(define-map permits
  uint
  {
    applicant: principal,
    permit-type: (string-utf8 50),
    details: (string-utf8 256),
    location: (string-utf8 100),
    duration: uint,
    complexity: uint,
    state: (string-utf8 20),
    fee-amount: uint,
    inspector: (optional principal),
    evidence-hash: (optional (buff 32)),
    currency: (string-utf8 20),
    status: bool
  }
)
(define-map permit-updates
  uint
  {
    update-state: (string-utf8 20),
    updater: principal,
    note: (string-utf8 100)
  }
)
(define-map permit-fees
  uint
  uint
)
(define-read-only (get-permit (id uint))
  (map-get? permits id)
)
(define-read-only (get-permit-update (id uint))
  (map-get? permit-updates id)
)
(define-read-only (get-permit-fee (id uint))
  (map-get? permit-fees id)
)
(define-private (validate-applicant (applicant principal))
  (if (not (is-eq applicant 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-APPLICANT))
)
(define-private (validate-permit-type (type (string-utf8 50)))
  (if (or (is-eq type u"building") (is-eq type u"business") (is-eq type u"environmental"))
      (ok true)
      (err ERR-INVALID-PERMIT-TYPE))
)
(define-private (validate-details (details (string-utf8 256)))
  (if (and (> (len details) u0) (<= (len details) u256))
      (ok true)
      (err ERR-INVALID-DETAILS))
)
(define-private (validate-location (loc (string-utf8 100)))
  (if (and (> (len loc) u0) (<= (len loc) u100))
      (ok true)
      (err ERR-INVALID-LOCATION))
)
(define-private (validate-duration (dur uint))
  (if (and (> dur u0) (<= dur u365))
      (ok true)
      (err ERR-INVALID-DURATION))
)
(define-private (validate-complexity (comp uint))
  (if (and (>= comp u1) (<= comp u5))
      (ok true)
      (err ERR-INVALID-COMPLEXITY))
)
(define-private (validate-state (state (string-utf8 20)))
  (if (or (is-eq state u"submitted") (is-eq state u"under-review") (is-eq state u"inspection-scheduled") (is-eq state u"inspected") (is-eq state u"approved") (is-eq state u"rejected") (is-eq state u"finalized"))
      (ok true)
      (err ERR-INVALID-STATE))
)
(define-private (validate-fee (fee uint))
  (if (> fee u0)
      (ok true)
      (err ERR-INVALID-FEE))
)
(define-private (validate-inspector (inspector principal))
  (if (not (is-eq inspector 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-INSPECTOR))
)
(define-private (validate-evidence (evidence (buff 32)))
  (if (is-eq (len evidence) u32)
      (ok true)
      (err ERR-INVALID-EVIDENCE))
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
(define-public (set-authority (auth principal))
  (begin
    (try! (validate-applicant auth))
    (asserts! (is-none (var-get authority-principal)) (err ERR-AUTHORITY-NOT-SET))
    (var-set authority-principal (some auth))
    (ok true)
  )
)
(define-public (submit-application
  (permit-type (string-utf8 50))
  (details (string-utf8 256))
  (location (string-utf8 100))
  (duration uint)
  (complexity uint)
  (currency (string-utf8 20))
)
  (let (
    (next-id (var-get next-permit-id))
    (max-p (var-get max-permits))
    (auth (var-get authority-principal))
  )
    (asserts! (< next-id max-p) (err ERR-MAX-PERMITS-EXCEEDED))
    (try! (validate-permit-type permit-type))
    (try! (validate-details details))
    (try! (validate-location location))
    (try! (validate-duration duration))
    (try! (validate-complexity complexity))
    (try! (validate-currency currency))
    (asserts! (is-some auth) (err ERR-AUTHORITY-NOT-SET))
    (map-set permits next-id
      {
        applicant: tx-sender,
        permit-type: permit-type,
        details: details,
        location: location,
        duration: duration,
        complexity: complexity,
        state: u"submitted",
        fee-amount: u0,
        inspector: none,
        evidence-hash: none,
        currency: currency,
        status: true
      }
    )
    (var-set next-permit-id (+ next-id u1))
    (print { event: "application-submitted", id: next-id })
    (ok next-id)
  )
)
(define-public (set-fee (permit-id uint) (fee uint))
  (let ((permit (map-get? permits permit-id)))
    (match permit
      p
      (begin
        (asserts! (is-eq (get applicant p) tx-sender) (err ERR-NOT-AUTHORIZED))
        (try! (validate-fee fee))
        (map-set permit-fees permit-id fee)
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)
(define-public (pay-fee (permit-id uint) (amount uint))
  (let ((permit (map-get? permits permit-id)) (fee (map-get? permit-fees permit-id)))
    (match permit
      p
      (begin
        (asserts! (is-eq (get applicant p) tx-sender) (err ERR-NOT-AUTHORIZED))
        (try! (validate-amount amount))
        (asserts! (is-some fee) (err ERR-INVALID-FEE))
        (asserts! (>= amount (unwrap! fee (err ERR-INVALID-FEE))) (err ERR-INVALID-AMOUNT))
        (try! (stx-transfer? amount tx-sender (unwrap! (var-get authority-principal) (err ERR-AUTHORITY-NOT-SET))))
        (map-set permits permit-id (merge p { fee-amount: amount }))
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)
(define-public (schedule-inspection (permit-id uint) (inspector principal))
  (let ((permit (map-get? permits permit-id)))
    (match permit
      p
      (begin
        (asserts! (is-eq (get state p) u"under-review") (err ERR-INVALID-STATE))
        (try! (validate-inspector inspector))
        (map-set permits permit-id (merge p { state: u"inspection-scheduled", inspector: (some inspector) }))
        (print { event: "inspection-scheduled", id: permit-id })
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)
(define-public (record-inspection (permit-id uint) (evidence (buff 32)) (pass bool))
  (let ((permit (map-get? permits permit-id)))
    (match permit
      p
      (begin
        (asserts! (is-eq (get state p) u"inspection-scheduled") (err ERR-INVALID-STATE))
        (try! (validate-evidence evidence))
        (map-set permits permit-id (merge p { state: (if pass u"inspected" u"rejected"), evidence-hash: (some evidence), status: pass }))
        (print { event: "inspection-recorded", id: permit-id, pass: pass })
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)
(define-public (approve-permit (permit-id uint))
  (let ((permit (map-get? permits permit-id)))
    (match permit
      p
      (begin
        (asserts! (is-eq (unwrap! (var-get authority-principal) (err ERR-AUTHORITY-NOT-SET)) tx-sender) (err ERR-NOT-AUTHORIZED))
        (asserts! (is-eq (get state p) u"inspected") (err ERR-INVALID-STATE))
        (map-set permits permit-id (merge p { state: u"approved" }))
        (print { event: "permit-approved", id: permit-id })
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)
(define-public (reject-permit (permit-id uint) (note (string-utf8 100)))
  (let ((permit (map-get? permits permit-id)))
    (match permit
      p
      (begin
        (asserts! (is-eq (unwrap! (var-get authority-principal) (err ERR-AUTHORITY-NOT-SET)) tx-sender) (err ERR-NOT-AUTHORIZED))
        (asserts! (or (is-eq (get state p) u"inspected") (is-eq (get state p) u"under-review")) (err ERR-INVALID-STATE))
        (map-set permits permit-id (merge p { state: u"rejected", status: false }))
        (map-set permit-updates permit-id { update-state: u"rejected", updater: tx-sender, note: note })
        (print { event: "permit-rejected", id: permit-id })
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)
(define-public (finalize-permit (permit-id uint))
  (let ((permit (map-get? permits permit-id)))
    (match permit
      p
      (begin
        (asserts! (or (is-eq (get state p) u"approved") (is-eq (get state p) u"rejected")) (err ERR-INVALID-STATE))
        (map-set permits permit-id (merge p { state: u"finalized" }))
        (print { event: "permit-finalized", id: permit-id })
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)
(define-public (update-permit-state (permit-id uint) (new-state (string-utf8 20)))
  (let ((permit (map-get? permits permit-id)))
    (match permit
      p
      (begin
        (asserts! (is-eq (unwrap! (var-get authority-principal) (err ERR-AUTHORITY-NOT-SET)) tx-sender) (err ERR-NOT-AUTHORIZED))
        (try! (validate-state new-state))
        (map-set permits permit-id (merge p { state: new-state }))
        (map-set permit-updates permit-id { update-state: new-state, updater: tx-sender, note: u"" })
        (ok true)
      )
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)
(define-public (get-permit-count)
  (ok (var-get next-permit-id))
)
(define-public (check-permit-status (id uint))
  (let ((permit (map-get? permits id)))
    (match permit
      p (ok (get status p))
      (err ERR-PERMIT-NOT-FOUND)
    )
  )
)