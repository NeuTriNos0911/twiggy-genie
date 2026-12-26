# Voice, appearance and group notification release

Application source [a9346ef](https://github.com/NeuTriNos0911/twiggy-genie/commit/a9346efa8d840c271f03e216d2c304ef8c899245) was pushed on 26 December 2026 with both author and committer set to **neutrinos**. [Vercel deployed successfully](https://vercel.com/twiggy6/twiggy-genie/Dv1UpacpoCsKPZM2u3NYCY1ao9wG), and [GitHub CI passed](https://github.com/NeuTriNos0911/twiggy-genie/actions/runs/51928869967). The public site is [Twiggy Genie](https://twiggy-genie-nine-chi.vercel.app).

| Check                          | Observed result                                                                                                           | Evidence                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Local CI                       | Formatting, lint, types, 156 tests and production build passed; five opt-in tests skipped                                 | GitHub CI also verifies the source                                                           |
| Hosted UI                      | 32/32 Chrome regressions passed with intercepted API responses                                                            | [Hosted UI](./hosted-ui.json)                                                                |
| Live app and MCP               | 2/2 audits passed, exercising all 12 tools and 11 adversarial scenarios                                                   | [Live audit](./live-audit.json)                                                              |
| Extra live agent safety        | 8/8 passed                                                                                                                | [Safety checks](./production-regressions.json)                                               |
| Deterministic chat guards      | 2/2 passed without model requests                                                                                         | [Guards](./deterministic-chat-guards.json)                                                   |
| Theme                          | Light/dark selection survived reload and workspace navigation                                                             | Feature-run records below                                                                    |
| Group notifications            | Both pending requests and direct joins alerted the host without Refresh; Members acknowledged the dot; no guest alert     | Feature-run records below                                                                    |
| English and Hinglish detection | Both generated audio samples transcribed successfully with their language codes                                           | [First feature run](./new-features-initial-native-timeout.json)                              |
| Native browser recording       | Real Chrome capture sent WebM to the production endpoint and populated the draft                                          | [Standalone diagnostic](./native-mic-diagnostic.json), [final voice flow](./voice-flow.json) |
| Automatic read-aloud           | Mic use enabled it, and a new real Gemini reply was dispatched for speech; suggestions left the cart and order list empty | [Final voice flow](./voice-flow.json)                                                        |

These are separate checks, not a new complete 40-intent evaluation. Hosted UI tests mock application responses; the live app/MCP, safety, notification and voice checks use production services and the configured Gemini provider.

## Observed failures and follow-ups

The first feature wrapper used the wrong restaurant response property (`restaurants` instead of the existing `results` contract); it stopped after the theme check. That harness failure is preserved in [the initial report](./new-features-harness-initial.json). The wrapper was corrected without application changes.

The next feature run passed theme, both notification modes, voice input validation and English/Hinglish detection, then timed out waiting for the browser draft. Its missing network diagnostics do not establish the root cause. A standalone recording subsequently returned HTTP 200 and populated the draft. A later combined run passed through English detection but received **HTTP 503 VOICE_UNAVAILABLE** for the Hinglish clip; this remains in [that run's report](./new-features.json). The API redacts provider details, so the cause of that 503 is unverified.

The final focused native-mic-to-reply flow passed without application changes. Earlier successful Hinglish detection remains valid; the later 503 is retained rather than treated as a pass. Voice therefore has demonstrated success with an observed intermittent failure, not a reliability guarantee. Gemini availability and free quota can affect both chat and transcription.

Recordings used generated speech, including a native Chrome fake-microphone fixture that loops its source WAV. Repeated words in its transcript reflect the recorded input. Read-aloud verification observes speech-synthesis dispatch while suppressing audible playback; physical microphones, speakers, Safari and a full screen-reader audit remain unverified.

## Test data and account settings

Each run removed only its exact newly captured evaluator/signup accounts and their simulated orders; host-owned test groups were removed by the existing account cascade. Every recorded cleanup passed. Owner and pre-existing records were excluded. No billing, credential or schema changes were made. The owner confirmations in [SUBMISSION.md](../../SUBMISSION.md) still apply.
