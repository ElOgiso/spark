# Session-title repository tests (private review harness)

Self-contained: imports the branch's actual
`src/app/backend/repositories/conversationSessionRepository.ts` and
`src/app/services/chat/sessionTitle.ts` byte-for-byte. The loader only
redirects `../supabaseClient` to the controllable stub in this folder;
real localStorage cache code runs. No install, no build, no network,
no production data.

Run from repo root (Node >= 22, type stripping):

```sh
node --experimental-strip-types --loader ./tests/session-title/loader.mjs tests/session-title/test-repository.mjs
```

Expected: all repository tests pass, exit code 0.

Helper tests:

```sh
node --experimental-strip-types --loader ./tests/session-title/loader.mjs --test src/app/services/chat/sessionTitle.test.ts
```
