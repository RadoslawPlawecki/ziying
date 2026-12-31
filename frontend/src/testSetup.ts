/* Runs before every test file: each test starts without the API answers kept by an earlier test, and Motion's
   animations end at once, a rating counts as soon as its buttons are there (jsdom draws nothing; the motion itself is checked frame by frame in the walkthrough). */
import { endFrames } from './testFrames'
import { MotionGlobalConfig } from 'motion/react'
import { afterAll, beforeEach } from 'vitest'
import { clearApiCache } from './api'
import { rateGuard } from './rateGuard'

MotionGlobalConfig.skipAnimations = true
rateGuard.ms = 0

beforeEach(() => clearApiCache())
afterAll(endFrames)
