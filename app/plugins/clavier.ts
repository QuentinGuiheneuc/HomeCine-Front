/**
 * v-clavier : un élément cliquable qui n'est pas un bouton (carte, ligne) s'atteint au Tab
 * et s'active à Entrée ou Espace, comme un bouton. Son nom : son texte, ou un aria-label.
 * v-clavier="false" : inactif (ex. pochette modifiable seulement dans une playlist maison).
 */
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.directive<HTMLElement, boolean | undefined>('clavier', {
    getSSRProps: ({ value }) => (value === false ? {} : { role: 'button', tabindex: 0 }),
    mounted(el, { value }) {
      if (value === false) return
      if (!el.hasAttribute('role')) el.setAttribute('role', 'button')
      el.tabIndex = 0
      el.addEventListener('keydown', (e) => {
        // un bouton intérieur garde ses touches
        if (e.target !== el || (e.key !== 'Enter' && e.key !== ' ')) return
        e.preventDefault()
        el.click()
      })
    }
  })
})
