import { expect, it } from 'vitest'
import { callArguments, readCss, ruleLines } from './testSources'

it('ruleLines: a line for each rule, however it is laid out', () => {
  const one = ".a, .b { color: red; gap: 0; }\n@media (min-width: 1px) { .c { gap: 0; } .d { gap: 0; } }\n@import 'x';\n"
  expect(ruleLines(one)).toBe(one)
  expect(
    ruleLines("/* x { */\n.a,\n.b {\n  color: red;\n  gap: 0;\n}\n\n@media (min-width: 1px) {\n  .c {\n    gap: 0;\n  }\n  .d { gap: 0; }\n}\n@import 'x';\n"),
  ).toBe(one)
  expect(readCss().split('\n').length).toBeGreaterThan(500)
})
it('callArguments: the whole call, over several lines too', () => {
  expect(callArguments("show('a')\nshow(\n  { text: f('b') },\n)\nother('c')", /show/)).toEqual(["'a'", "{ text: f('b') },\n"])
})
