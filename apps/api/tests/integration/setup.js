import { appendFileSync } from 'node:fs';
import { afterAll, expect } from 'vitest';
import { adminWritesSeen, unauditedAdminWrites } from '../../src/middleware/auditCoverage.js';
import { COVERAGE_FILE } from './auditCoverageFile.js';

afterAll(() => {
  // Every admin write a test makes must have written an audit-log entry…
  expect(unauditedAdminWrites(), 'admin writes without an audit entry').toEqual([]);
  // …and globalSetup's teardown checks that every admin write route was exercised.
  const file = expect.getState().testPath?.split('/').pop();
  appendFileSync(COVERAGE_FILE, [`# ${file}`, ...adminWritesSeen()].join('\n') + '\n');
});
