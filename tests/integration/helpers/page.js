import { configure, within } from '@testing-library/dom'
import { JSDOM } from 'jsdom'

// A query that finds nothing says what it looked for and what the page has
// instead; the page's whole HTML after that would bury it.
configure({
  getElementError (message) {
    const error = new Error(message)
    error.name = 'TestingLibraryElementError'

    return error
  }
})

/**
 * A rendered page, to find what a test checks the way a user finds it - by
 * its role and name, its label or its text - with Testing Library's queries,
 * rather than by matching the HTML as a string.
 *
 * @param {string} html - A response's payload
 * @returns {ReturnType<typeof within> & {document: Document}}
 */
function pageOf (html) {
  const { document } = new JSDOM(html).window

  return { document, ...within(document.querySelector('main')) }
}

export { pageOf }
