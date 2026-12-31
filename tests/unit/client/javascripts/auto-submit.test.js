// @vitest-environment jsdom
import { initAutoSubmit } from '../../../../src/client/javascripts/auto-submit.js'

test('submits only the forms marked to submit themselves', () => {
  document.body.innerHTML = `
    <form id="auto" data-auto-submit><button type="submit">Continue</button></form>
    <form id="other"><button type="submit">Other</button></form>
  `
  const submitted = []

  document.addEventListener('submit', (event) => {
    event.preventDefault()
    submitted.push(event.target.id)
  })

  initAutoSubmit()

  expect(submitted).toEqual(['auto'])
})
