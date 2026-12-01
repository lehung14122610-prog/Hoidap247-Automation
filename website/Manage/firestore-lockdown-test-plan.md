# Firestore emulator security regression plan

Run these in CI with Firebase Emulator Suite:

- Unauthenticated users can only read `config/public`.
- Every signed-in role is denied direct browser reads and writes to `users`, `usage`, `ai_metrics`, `daily_questions`, `proCodes`, `feedbacks`, `submissions`, `voteBlacklist`, `changeRequests` and `config/secrets`.
- A user cannot mutate `isPro`, `proExpiresAt`, `role`, referral fields, quota documents or Pro codes.
- `config/public` contains no prompt, model, key, internal routing or owner metadata.

Service-account calls are intentionally excluded: Firestore Rules never apply to server IAM calls. Worker unit/integration tests must therefore cover authentication, RBAC, request validation and concurrency separately.
