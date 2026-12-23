/** Un ami peut avoir sa propre installation : son app lit le calendrier ici, depuis une autre adresse.
 *  Aucun cookie ni identifiant en jeu : seul le code secret du calendrier donne accès. */
export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
export const open = (res: Response) => { for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v); return res; };
