import { parentPort } from 'node:worker_threads';
import { makeWeek, type MakeWeekInput } from '@eat2goal/shared';

// The planner's own thread (started by planRunner.ts), so making a plan never holds up other requests. No database and no
// logging here: the input has what the user eats, avoids and is allergic to. Import only packages, so it also runs from source.

parentPort!.on('message', (input: MakeWeekInput) => {
  makeWeek(input).then(
    (result) => parentPort!.postMessage({ result }),
    // Not even the error: its text can hold a dish of the user.
    () => parentPort!.postMessage({}),
  );
});
