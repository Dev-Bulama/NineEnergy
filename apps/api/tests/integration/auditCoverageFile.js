import os from 'node:os';
import path from 'node:path';

export const COVERAGE_FILE = path.join(os.tmpdir(), 'nine-admin-write-coverage.txt');
