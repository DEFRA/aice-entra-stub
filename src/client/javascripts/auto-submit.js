/**
 * Submits each form marked `data-auto-submit` as soon as the page loads, as
 * Entra's own form_post page does. The form's button is there for anything
 * that runs no JavaScript.
 *
 * @param {ParentNode} [root]
 */
function initAutoSubmit (root = document) {
  for (const form of root.querySelectorAll('form[data-auto-submit]')) {
    form.requestSubmit()
  }
}

export { initAutoSubmit }
