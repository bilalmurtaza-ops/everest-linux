#!/usr/bin/env node
/**
 * Executable entry point for `everest-ctl`.
 */

import { runCli } from './cli.js';

const code = await runCli(process.argv.slice(2));
process.exitCode = code;
