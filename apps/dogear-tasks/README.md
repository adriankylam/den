# Dogear Tasks

Dogear's tasks for Adrian's other apps, plus the clock that sends task reminders. It has no web
address: Kennel, Paws and Satchel call it over a service binding, with no key.

```jsonc
{ "binding": "DOGEAR", "service": "dogear-tasks", "entrypoint": "DogearTasks" }
```

`DogearTasks` (`src/entry.js`) has `listTasks`, `addTask`, `completeTask` and `listProjects`.
Every method returns `{ ok: true, … }` or `{ ok: false, code, error, status }`.

## Why it is separate

Dogear shows things from Kennel, Paws and Satchel, and all three add or read Dogear tasks. When
those tasks were part of the Dogear Worker, the apps depended on each other in a circle. Here they
point down to this small Worker instead. Keep it that way: it may call shared services (Howl), but
never Dogear or an app that uses it.

It works on Dogear's own database and shares its code (`../dogear/src/taskapi.js`, `tasks.js`,
`db.js`, `push.js`), so there is one set of task rules. Dogear's build doesn't watch this folder, but this
one has to watch Dogear's: see Setup.

## Reminders

One Durable Object (`src/reminders.js`) holds one alarm, set for the next reminder. Dogear wakes it
whenever tasks change, and so does `addTask` or `completeTask`. It also starts itself the first time an app asks for
tasks. Browser alerts go out through Howl.

## Setup

Workers Builds, on the `den` repository: root directory `apps/dogear-tasks`, deploy command
`npx wrangler deploy`, watch `apps/dogear-tasks/*`, `apps/dogear/src/*`, `apps/dogear/public/assets/*` and `packages/*`.
It needs no secrets, no domain and no Access application.
