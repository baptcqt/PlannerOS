// Pendant l'ouverture / la fermeture de la vue calendrier, les cartes ne s'animent pas en position
// (sinon les tâches seules glissaient, alors que les groupes se replaçaient directement).
import { createContext } from 'react';

export const FreezeLayout = createContext(false);
