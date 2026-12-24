/* Lecteur affiché par les players (barre de /musique, mini-lecteur de la sidebar) :
 *  1. Sélection manuelle via LecteurSlideover (activeLecteurId)
 *  2. Premier en lecture
 *  3. Premier alive
 *  4. Premier de la liste
 */
export function useActiveLecteur() {
  const { activeLecteurId } = useDashboard()
  const ws = useLecteursWs()
  return computed(() => {
    const list = ws.lecteurs.value
    if (activeLecteurId.value != null) {
      const selected = list.find(l => l.id === activeLecteurId.value)
      if (selected) return selected
    }
    return list.find(l => l.playing) ?? list.find(l => l.alive) ?? list[0] ?? null
  })
}
