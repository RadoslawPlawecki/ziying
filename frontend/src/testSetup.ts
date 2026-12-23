/* Runs before every test file: each test starts without the API answers kept by an earlier test, and Motion's
   animations end at once (jsdom draws nothing; the motion itself is checked frame by frame in the walkthrough). */
import { MotionGlobalConfig } from 'motion/react'
import { beforeEach } from 'vitest'
import { clearApiCache } from './api'

MotionGlobalConfig.skipAnimations = true

beforeEach(() => clearApiCache())
