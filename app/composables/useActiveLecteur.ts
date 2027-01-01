/* Lecteur affiché par les players (barre de /musique, mini-lecteur de la sidebar, file) :
 *  1. Sélection manuelle via LecteurSlideover (activeLecteurId), même à l'arrêt
 *  2. Un lecteur qui joue vraiment (playing et pas paused) ; celui déjà affiché d'abord
 *  3. Rien ne joue : celui déjà affiché tant qu'il est allumé (une pause ne fait pas sauter la barre)
 *  4. Un lecteur en pause : YouTube, fichiers, Deezer… gardent playing: true en pause
 *  5. Premier alive
 *  6. Premier de la liste
 */
// commun à tous les players : la barre et la file gardent le même lecteur
let affiche: number | undefined

export function useActiveLecteur() {
  const { activeLecteurId } = useDashboard()
  const ws = useLecteursWs()
  return computed(() => {
    const list = ws.lecteurs.value
    const choisi = activeLecteurId.value != null ? list.find(l => l.id === activeLecteurId.value) : undefined
    const joue = list.filter(l => l.playing && !l.paused)
    const l = choisi ?? joue.find(x => x.id === affiche) ?? joue[0]
      ?? list.find(x => x.id === affiche && x.alive)
      ?? list.find(x => x.playing) ?? list.find(x => x.alive) ?? list[0] ?? null
    affiche = l?.id
    return l
  })
}
