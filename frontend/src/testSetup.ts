/* Runs before every test file: each test starts without the API answers kept by an earlier test. */
import { beforeEach } from 'vitest'
import { clearApiCache } from './api'

beforeEach(() => clearApiCache())
