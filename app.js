"use strict";
/* ==========================================================================
   Galetto : logique de la page (une seule page, aucun serveur).
   ========================================================================== */

// ===== A REMPLIR avant de partager la page =================================
// 1) "Website ID" Umami Cloud (compte en region UE). Tant qu'il est vide,
//    AUCUN script n'est charge et AUCUNE mesure n'est envoyee.
const UMAMI_WEBSITE_ID = "ff98e398-67e7-491a-817d-f21a82bf2090";
//    Adresse du script : celle affichee par Umami dans "Tracking code".
const UMAMI_SCRIPT_URL = "https://cloud.umami.is/script.js";
//    Conseille : le domaine publie (ex. "moncompte.github.io"), pour ne rien
//    compter depuis les essais en local. Vide = tous les domaines.
const UMAMI_DOMAINES = "matt-tms8.github.io";
// 2) Adresse du formulaire Tally (mode "embed"), par exemple "https://tally.so/embed/XXXXXX".
//    Tant qu'elle est vide, la page affiche un encadre "A REMPLACER".
const TALLY_URL = "https://tally.so/embed/o9BDpO?hideTitle=1";
// 3) Responsable affiche (D-71) : prenom et nom de P1, e-mail dedie au projet.
//    A remplir AVANT de partager la page (vides : la page affiche "a venir").
const RESPONSABLE_PRENOM = "Mattis";
const RESPONSABLE_NOM = "THOMAS";
const CONTACT_EMAIL = "galetto.app@gmail.com";
// ===========================================================================

const CLE_STOCKAGE = "galetto.v3";
const ANCIENNE_CLE = "galetto.v2";   // ancienne version a 6 puzzles par jour
const NB_PAR_JOUR = 3;           // puzzles.js est range par jour : facile, moyen, difficile (D-80)
const DUREE_CHOIX = 180;         // jours avant de redemander l'accord pour la mesure
const OFFRES = ["detente", "expert", "archives", "complet"];

// ---------- Textes (i18n) ----------
let langue = "fr";

function t(cle, vars) {
  const dico = window.I18N[langue] || window.I18N.fr;
  let texte = dico[cle];
  if (texte === undefined) texte = window.I18N.fr[cle];
  if (texte === undefined) return cle;
  texte = texte.split("{nb}").join(String(NB_PAR_JOUR));
  if (texte.indexOf("{resp}") !== -1) {
    const nom = (RESPONSABLE_PRENOM + " " + RESPONSABLE_NOM).trim();
    texte = texte.split("{resp}").join(nom || t("resp_defaut"));
  }
  if (texte.indexOf("{contact}") !== -1) {
    texte = texte.split("{contact}").join(CONTACT_EMAIL || t("contact_defaut"));
  }
  if (vars) {
    Object.keys(vars).forEach(function (k) {
      texte = texte.split("{" + k + "}").join(String(vars[k]));
    });
  }
  return texte;
}

// ---------- Etat enregistre dans le navigateur (localStorage) ----------
let etat = null;

function nouvelEtat() {
  return { first: null, lang: null, solved: {}, boards: {}, date3: null,
           events: {}, ami: false, src: null, mesure: null, mesureDate: null };
}

function lireEtat() {
  try {
    const brut = localStorage.getItem(CLE_STOCKAGE);
    if (brut) return Object.assign(nouvelEtat(), JSON.parse(brut));
  } catch (e) { /* stockage indisponible : on joue sans sauvegarde */ }
  return null;
}

// Ancienne version : les numeros de puzzles ont change. On ne reprend que la
// langue et le marqueur "ami", puis on efface l'ancienne sauvegarde.
function reprendreAncien() {
  const neuf = nouvelEtat();
  try {
    const ancien = JSON.parse(localStorage.getItem(ANCIENNE_CLE));
    if (ancien) {
      neuf.lang = ancien.lang || null;
      neuf.ami = !!ancien.ami;
    }
    localStorage.removeItem(ANCIENNE_CLE);
  } catch (e) { /* ignore */ }
  return neuf;
}

function sauver() {
  try { localStorage.setItem(CLE_STOCKAGE, JSON.stringify(etat)); } catch (e) { /* ignore */ }
}

// ---------- Dates ----------
function deuxChiffres(x) { return (x < 10 ? "0" : "") + x; }

function aujourdhui() {
  const d = new Date();
  return d.getFullYear() + "-" + deuxChiffres(d.getMonth() + 1) + "-" + deuxChiffres(d.getDate());
}

// Nombre de jours entre deux dates "AAAA-MM-JJ" (b - a)
function ecartJours(a, b) {
  const pa = a.split("-"), pb = b.split("-");
  const ta = Date.UTC(+pa[0], +pa[1] - 1, +pa[2]);
  const tb = Date.UTC(+pb[0], +pb[1] - 1, +pb[2]);
  return Math.round((tb - ta) / 86400000);
}

// ---------- Mesure Umami Cloud (sans cookie ; aucun identifiant envoye par la page) ----------
let umamiPret = false;   // vrai quand le script Umami est charge

function nettoyerSrc(brut) {
  // lettres/chiffres seulement, 20 caracteres maximum
  return String(brut || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 20).toLowerCase();
}

function canal() { return etat.src || "direct"; }

function refusNavigateur() {
  return navigator.doNotTrack === "1" || window.doNotTrack === "1";
}

// Faux = la mesure est impossible ici : pas de bandeau.
function mesurePossible() {
  if (!UMAMI_WEBSITE_ID) return false;
  if (etat.ami) return false;                       // les amis/associes : jamais de mesure
  if (refusNavigateur()) return false;
  if (UMAMI_DOMAINES && UMAMI_DOMAINES.split(",").map(function (d) { return d.trim(); })
      .indexOf(location.hostname) === -1) return false;
  try { if (localStorage.getItem("umami.disabled")) return false; } catch (e) { /* ignore */ }
  return true;
}

// Faux = rien n'est charge, mis en file ni envoye.
function mesureActive() { return mesurePossible() && etat.mesure === "oui"; }

// Compte un evenement une seule fois par navigateur. Il est d'abord note "attente"
// (garde sur l'appareil), puis note "true" seulement une fois remis au script Umami.
function suivre(nom) {
  if (!mesureActive()) return;
  if (etat.events[nom]) return;         // deja envoye ou en attente
  etat.events[nom] = "attente";
  sauver();
  envoyerAttente();
}

function envoyerAttente() {
  if (!umamiPret || !mesureActive() || navigator.onLine === false) return;
  if (!window.umami || typeof window.umami.track !== "function") return;
  Object.keys(etat.events).forEach(function (nom) {
    if (etat.events[nom] !== "attente") return;
    const nomComplet = nom + "/" + canal();         // ex. "resolus_3/insta"
    // On choisit les champs un par un : ni referent, ni parametres d'adresse.
    window.umami.track(function (p) {
      return { website: p.website, hostname: p.hostname, language: p.language, screen: p.screen,
               title: "Galetto", url: location.pathname, referrer: "", name: nomComplet };
    });
    etat.events[nom] = true;
  });
  sauver();
}

function chargerUmami() {
  if (!mesureActive()) return;
  if (document.querySelector("script[data-website-id]")) { envoyerAttente(); return; }
  const s = document.createElement("script");
  s.defer = true;
  s.src = UMAMI_SCRIPT_URL;
  s.referrerPolicy = "no-referrer";
  s.setAttribute("data-website-id", UMAMI_WEBSITE_ID);
  s.setAttribute("data-auto-track", "false");       // aucune page vue automatique
  s.setAttribute("data-do-not-track", "true");
  s.setAttribute("data-exclude-search", "true");
  s.setAttribute("data-exclude-hash", "true");
  if (UMAMI_DOMAINES) s.setAttribute("data-domains", UMAMI_DOMAINES);
  s.onload = function () { umamiPret = true; envoyerAttente(); };
  // Script bloque ou hors ligne : les evenements restent "attente" pour la prochaine visite.
  document.head.appendChild(s);
}

// Appelee a l'arrivee (accord deja donne) ou au clic "Accepter".
function demarrerMesure() {
  if (!mesureActive()) return;
  chargerUmami();
  suivre("visite");                     // puis retours J2 / J7 apres le 3e puzzle resolu
  if (etat.date3) {
    const ecart = ecartJours(etat.date3, aujourdhui());
    if (ecart >= 1 && ecart <= 2) suivre("retour_j2");
    if (ecart >= 6 && ecart <= 8) suivre("retour_j7");
  }
}

function choisirMesure(oui) {
  etat.mesure = oui ? "oui" : "non";
  etat.mesureDate = aujourdhui();
  if (oui) {
    if (!etat.src && srcArrivee) etat.src = srcArrivee;
    sauver();
    demarrerMesure();
    surveillerOffres();                 // si l'encadre des offres est deja a l'ecran
  } else {
    etat.events = {};
    etat.date3 = null;
    etat.src = null;
    sauver();
  }
  rendreMesure();
}

// Bandeau de consentement et choix actuel (section Confidentialite).
function rendreMesure() {
  const bandeau = document.getElementById("bandeau-mesure");
  const possible = mesurePossible();
  bandeau.hidden = !(possible && etat.mesure === null);
  document.getElementById("etat-choix").textContent = t(
    refusNavigateur() ? "priv_choice_dnt" : (mesureActive() ? "priv_choice_on" : "priv_choice_off"));
  const bouton = document.getElementById("btn-choix");
  bouton.hidden = !possible;
  bouton.textContent = t(etat.mesure === "oui" ? "priv_choice_withdraw" : "priv_choice_accept");
}


// ---------- Puzzles du jour ----------
let params = null;
let jour = 1;
let courant = 0;       // 0 a 2 : quel puzzle du jour
let srcArrivee = null; // canal de ?src= : en memoire seulement tant qu'il n'y a pas d'accord
let observateur = null;
let vue = "puzzle";    // "puzzle" ou "fin"
let grille = [];       // grille[r*n + c] : 0 vide, 1 croix, 2 galet
let cases = [];        // boutons HTML des cases
let offreChoisie = null;   // derniere offre touchee (pour le message ; non enregistree)

function calculerJour() {
  const force = parseInt(params.get("jour"), 10);     // pour les tests : ?jour=5
  if (force > 0) return force;
  return ecartJours(etat.first, aujourdhui()) + 1;
}

function joursCycle() { return window.PUZZLES.length / NB_PAR_JOUR; }   // 14
function tourDuCycle() { return Math.floor((jour - 1) / joursCycle()); }

function puzzlesDuJour() {
  const debut = ((jour - 1) % joursCycle()) * NB_PAR_JOUR;
  return window.PUZZLES.slice(debut, debut + NB_PAR_JOUR);
}

function cle(p) { return tourDuCycle() === 0 ? String(p.id) : p.id + "r" + tourDuCycle(); }
function estResolu(p) { return !!etat.solved[cle(p)]; }
function toutResolu() { return puzzlesDuJour().every(estResolu); }
function nbResolusTotal() { return Object.keys(etat.solved).length; }
function puzzleCourant() { return puzzlesDuJour()[courant]; }

// ---------- Construction de la grille ----------
function construireGrille() {
  const p = puzzleCourant();
  const n = p.taille;
  const conteneur = document.getElementById("grille");
  conteneur.innerHTML = "";
  conteneur.style.setProperty("--n", n);
  cases = [];
  const sauvegarde = etat.boards[cle(p)];
  grille = [];
  for (let i = 0; i < n * n; i++) {
    grille.push(sauvegarde && sauvegarde.length === n * n ? parseInt(sauvegarde.charAt(i), 10) || 0 : 0);
  }
  for (let r = 0; r < n; r++) {
    const ligne = document.createElement("div");
    ligne.className = "ligne";
    ligne.setAttribute("role", "row");
    for (let c = 0; c < n; c++) {
      const g = p.regions[r][c];
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "gridcell");
      let classes = "case reg" + g;
      if (r === 0 || p.regions[r - 1][c] !== g) classes += " bh";
      if (c === 0 || p.regions[r][c - 1] !== g) classes += " bg";
      if (r === n - 1) classes += " bb";
      if (c === n - 1) classes += " bd";
      b.className = classes;
      b.dataset.r = r;
      b.dataset.c = c;
      b.tabIndex = (r === 0 && c === 0) ? 0 : -1;
      b.addEventListener("click", surCase);
      b.addEventListener("keydown", surTouche);
      ligne.appendChild(b);
      cases.push(b);
    }
    conteneur.appendChild(ligne);
  }
  rafraichirGrille();
}

// Conflits : deux galets sur la meme ligne/colonne/zone, ou qui se touchent.
function trouverConflits(p) {
  const n = p.taille;
  const galets = [];
  for (let i = 0; i < n * n; i++) {
    if (grille[i] === 2) galets.push({ r: Math.floor(i / n), c: i % n, i: i });
  }
  const mauvais = {};
  for (let a = 0; a < galets.length; a++) {
    for (let b = a + 1; b < galets.length; b++) {
      const A = galets[a], B = galets[b];
      const memeLigne = A.r === B.r;
      const memeColonne = A.c === B.c;
      const memeZone = p.regions[A.r][A.c] === p.regions[B.r][B.c];
      const contact = Math.abs(A.r - B.r) <= 1 && Math.abs(A.c - B.c) <= 1;
      if (memeLigne || memeColonne || memeZone || contact) {
        mauvais[A.i] = true;
        mauvais[B.i] = true;
      }
    }
  }
  return { nbGalets: galets.length, mauvais: mauvais };
}

function rafraichirGrille() {
  const p = puzzleCourant();
  const n = p.taille;
  const resolu = estResolu(p);
  const conflits = trouverConflits(p);
  for (let i = 0; i < n * n; i++) {
    const b = cases[i];
    const r = Math.floor(i / n), c = i % n;
    const g = p.regions[r][c];
    const enConflit = !!conflits.mauvais[i];
    b.classList.toggle("conflit", enConflit);
    b.innerHTML = "";
    if (grille[i] === 1) {
      const x = document.createElement("span");
      x.className = "croix";
      x.setAttribute("aria-hidden", "true");
      x.textContent = "×";
      b.appendChild(x);
    } else if (grille[i] === 2) {
      const gal = document.createElement("span");
      gal.className = "galet";
      gal.setAttribute("aria-hidden", "true");
      b.appendChild(gal);
    }
    let label = t("cell", { r: r + 1, c: c + 1, reg: t("reg_" + g), motif: t("motif_" + g),
                            etat: t("state_" + grille[i]) });
    if (enConflit) label += ", " + t("state_conflict");
    b.setAttribute("aria-label", label);
    b.setAttribute("aria-disabled", resolu ? "true" : "false");
  }
  document.getElementById("alerte").textContent =
    (!resolu && Object.keys(conflits.mauvais).length > 0) ? t("conflict_hint") : "";
  return { n: n, conflits: conflits };
}

// ---------- Actions du joueur ----------
function surCase(ev) {
  if (glisseFini) return;                        // le clic qui suit un glissement ne compte pas
  const b = ev.currentTarget;
  const p = puzzleCourant();
  if (estResolu(p)) return;                       // grille terminee : verrouillee
  const n = p.taille;
  const i = (+b.dataset.r) * n + (+b.dataset.c);
  grille[i] = (grille[i] + 1) % 3;                // vide -> croix -> galet -> vide
  suivre("demarre");                              // premier coup (une seule fois)
  etat.boards[cle(p)] = grille.join("");
  sauver();
  const info = rafraichirGrille();
  if (info.conflits.nbGalets === n && Object.keys(info.conflits.mauvais).length === 0) {
    gagner(p);
  }
}

// ---------- Glissement : poser (ou effacer) des croix en balayant le doigt ----------
// Un simple toucher garde son cycle (vide, croix, galet). Un glissement qui part d'une case
// vide met une croix sur chaque case VIDE traversee ; parti d'une croix, il les efface.
// Les galets ne sont jamais touches par un glissement.
let glisseFini = false;   // vrai juste apres un glissement, pour ignorer le clic qui le suit

function brancherGlissement() {
  const zone = document.getElementById("grille");
  let depart = null;      // { id, mode, derniere } pendant un appui
  function caseSous(x, y) {
    const el = document.elementFromPoint(x, y);
    const b = el && el.closest ? el.closest(".case") : null;
    return b && zone.contains(b) ? b : null;
  }
  function indice(b) { return (+b.dataset.r) * puzzleCourant().taille + (+b.dataset.c); }
  function appliquer(b) {
    const i = indice(b);
    if (depart.mode === "croix" && grille[i] === 0) { grille[i] = 1; return true; }
    if (depart.mode === "effacer" && grille[i] === 1) { grille[i] = 0; return true; }
    return false;
  }
  zone.addEventListener("pointerdown", function (ev) {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    const b = ev.target.closest ? ev.target.closest(".case") : null;
    if (!b || estResolu(puzzleCourant())) return;
    const v = grille[indice(b)];
    depart = { id: ev.pointerId, mode: v === 0 ? "croix" : (v === 1 ? "effacer" : "aucun"),
               premiere: b, derniere: b, actif: false };
  });
  zone.addEventListener("pointermove", function (ev) {
    if (!depart || ev.pointerId !== depart.id || depart.mode === "aucun") return;
    const b = caseSous(ev.clientX, ev.clientY);
    if (!b || b === depart.derniere) return;
    let change = false;
    if (!depart.actif) { depart.actif = true; change = appliquer(depart.premiere); }   // la case de depart aussi
    depart.derniere = b;
    if (appliquer(b)) change = true;
    if (change) rafraichirGrille();
  });
  function fin(ev) {
    if (!depart || ev.pointerId !== depart.id) return;
    if (depart.actif) {
      glisseFini = true;
      setTimeout(function () { glisseFini = false; }, 0);
      const p = puzzleCourant();
      suivre("demarre");
      etat.boards[cle(p)] = grille.join("");
      sauver();
    }
    depart = null;
  }
  zone.addEventListener("pointerup", fin);
  zone.addEventListener("pointercancel", fin);
  zone.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });   // pas de menu d'appui long
}

function gagner(p) {
  etat.solved[cle(p)] = true;
  // Le facile ET le moyen d'un meme jour (dans n'importe quel ordre).
  const sansDifficile = puzzlesDuJour().filter(function (q) { return q.difficulte !== "difficile"; });
  if (sansDifficile.every(estResolu)) suivre("resolus_2");
  // date3 n'est notee qu'avec l'accord pour la mesure.
  if (nbResolusTotal() >= 3 && !etat.date3 && etat.mesure === "oui") {
    etat.date3 = aujourdhui();
    suivre("resolus_3");
  }
  if (toutResolu()) suivre("resolus_jour");   // tous les puzzles d'un jour (une fois par navigateur)
  sauver();
  rendreTout();
  const suivant = document.getElementById("btn-suivant");
  if (suivant) suivant.focus();
}

function surTouche(ev) {
  // Fleches : on se deplace dans la grille. Entree/Espace : geres par le bouton.
  const p = puzzleCourant();
  const n = p.taille;
  let r = +ev.currentTarget.dataset.r, c = +ev.currentTarget.dataset.c;
  if (ev.key === "ArrowRight") c++;
  else if (ev.key === "ArrowLeft") c--;
  else if (ev.key === "ArrowDown") r++;
  else if (ev.key === "ArrowUp") r--;
  else return;
  ev.preventDefault();
  if (r < 0 || c < 0 || r >= n || c >= n) return;
  cases.forEach(function (b) { b.tabIndex = -1; });
  const cible = cases[r * n + c];
  cible.tabIndex = 0;
  cible.focus();
}

function effacer() {
  const p = puzzleCourant();
  if (estResolu(p)) return;
  grille = grille.map(function () { return 0; });
  delete etat.boards[cle(p)];
  sauver();
  rafraichirGrille();
}

function aller(index) {
  courant = index;
  vue = "puzzle";
  rendreTout();
}

function puzzleSuivant() {
  const liste = puzzlesDuJour();
  // prochain puzzle non resolu apres le courant, sinon le premier non resolu
  for (let k = 1; k <= liste.length; k++) {
    const idx = (courant + k) % liste.length;
    if (!estResolu(liste[idx])) { aller(idx); return; }
  }
  vue = "fin";
  rendreTout();
}

// ---------- Affichage ----------
function rendreTout() {
  // textes fixes
  document.documentElement.lang = langue;
  document.title = t("title");
  document.querySelectorAll("[data-i18n]").forEach(function (el) {
    el.textContent = t(el.getAttribute("data-i18n"));
  });
  document.getElementById("langue").value = langue;
  rendreMesure();

  const fin = (vue === "fin") && toutResolu();
  document.getElementById("ecran-puzzle").hidden = fin;
  document.getElementById("ecran-fin").hidden = !fin;
  rendreOffres(fin);
  rendreFin();
  if (fin) return;

  const p = puzzleCourant();
  const liste = puzzlesDuJour();
  // ligne d'info
  document.getElementById("info-jour").textContent =
    t("day_label", { j: jour }) + " · " + t("puzzle_label", { k: courant + 1 }) +
    " · " + t("size_label", { n: p.taille }) + " · " + t("diff_" + p.difficulte) +
    " · " + t("take_time");
  // onglets
  const onglets = document.getElementById("onglets");
  onglets.setAttribute("aria-label", t("tabs_label"));
  onglets.innerHTML = "";
  liste.forEach(function (q, idx) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "onglet" + (estResolu(q) ? " fait" : "");
    b.textContent = t("diff_" + q.difficulte);
    b.setAttribute("aria-label", t("tab_label", { k: idx + 1, diff: t("diff_" + q.difficulte) }) +
      (estResolu(q) ? " (" + t("tab_done") + ")" : ""));
    if (idx === courant) b.setAttribute("aria-current", "true");
    b.addEventListener("click", function () { aller(idx); });
    onglets.appendChild(b);
  });
  document.getElementById("grille").setAttribute("aria-label", t("grid_label", { n: p.taille }));
  // grille (reconstruite seulement si le puzzle a change)
  const grilleEl = document.getElementById("grille");
  if (grilleEl.dataset.cle !== cle(p)) {
    construireGrille();
    grilleEl.dataset.cle = cle(p);
  } else {
    rafraichirGrille();
  }
  // victoire
  const resolu = estResolu(p);
  document.getElementById("victoire").hidden = !resolu;
  if (resolu) {
    document.getElementById("victoire-texte").textContent = t("win_" + (p.id % 4));
    document.getElementById("btn-suivant").textContent = toutResolu() ? t("finish") : t("next");
  }
  document.getElementById("btn-effacer").hidden = resolu;
  document.getElementById("btn-fin").hidden = !toutResolu();
  document.getElementById("boucle").hidden = tourDuCycle() === 0;
}

function rendreFin() {
  document.getElementById("consentement").textContent = t("consent");
  const zone = document.getElementById("tally-conteneur");
  // On ne (re)cree le contenu que s'il est vide : on ne recharge pas le formulaire.
  if (!zone.firstChild && !document.getElementById("zone-mail").hidden) montrerFormulaire();
}

// Encadre des offres : des le 3e puzzle resolu (sous la grille) et sur l'ecran de fin.
// Faux boutons : rien n'est vendu, aucun paiement n'est possible.
function rendreOffres(fin) {
  const visible = fin || nbResolusTotal() >= 3;
  document.getElementById("offres").hidden = !visible;
  OFFRES.forEach(function (id) {
    document.getElementById("btn-offre-" + id).textContent =
      t("offre_bouton", { prix: t("offre_" + id + "_prix") });
  });
  document.getElementById("msg-offre").hidden = !offreChoisie;
  if (offreChoisie) {
    const nom = t("offre_" + offreChoisie + "_nom");
    const prix = t("offre_" + offreChoisie + "_prix");
    document.getElementById("msg-offre-texte").textContent =
      t("offre_msg_texte", { offre: nom, prix: prix, offer: nom, price: prix });
  }
  // Le champ e-mail : sur l'ecran de fin, ou juste apres le choix d'une offre.
  document.getElementById("bloc-mail").hidden = !(fin || offreChoisie);
  document.getElementById("p-retour").hidden = !fin;
  // Vieux navigateur sans IntersectionObserver : on compte des que l'encadre est affiche.
  if (visible && !window.IntersectionObserver) suivre("offre_vue");
}

// "offre_vue" : seulement quand au moins un quart de l'encadre est vraiment a l'ecran.
function surveillerOffres() {
  if (!window.IntersectionObserver) return;
  if (observateur) observateur.disconnect();
  observateur = new IntersectionObserver(function (entrees) {
    if (entrees.some(function (e) { return e.isIntersecting && e.intersectionRatio >= 0.25; })) {
      suivre("offre_vue");
    }
  }, { threshold: 0.25 });
  observateur.observe(document.getElementById("offres"));
}

function choisirOffre(id) {
  offreChoisie = id;
  suivre("offre_vue");
  // Seul le PREMIER clic du navigateur est compte : "clic_acheter" + l'offre de ce clic.
  if (!etat.events.clic_acheter) {
    suivre("clic_acheter");
    suivre("clic_offre_" + id);
  }
  rendreTout();
  document.getElementById("msg-offre").scrollIntoView({ block: "nearest" });
}

function montrerFormulaire() {
  const zone = document.getElementById("tally-conteneur");
  zone.innerHTML = "";
  if (TALLY_URL) {
    const f = document.createElement("iframe");
    f.src = TALLY_URL;
    f.title = t("end_mail_title");
    f.loading = "lazy";
    f.setAttribute("referrerpolicy", "no-referrer");
    zone.appendChild(f);
  } else {
    const d = document.createElement("div");
    d.className = "placeholder";
    d.textContent = t("tally_placeholder");
    zone.appendChild(d);
  }
}

// Tally previent la page quand le formulaire est envoye (message "Tally.FormSubmitted").
function surMessage(ev) {
  if (!TALLY_URL) return;
  if (String(ev.origin).indexOf("tally.so") === -1) return;
  let donnees = ev.data;
  try { if (typeof donnees === "string") donnees = JSON.parse(donnees); } catch (e) { return; }
  if (donnees && donnees.event === "Tally.FormSubmitted") {
    suivre("email_laisse");
    document.getElementById("mail-merci").hidden = false;
  }
}

// ---------- Demarrage ----------
function nettoyerUrl(aEnlever) {
  try {
    aEnlever.forEach(function (k) { params.delete(k); });
    const qs = params.toString();
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
  } catch (e) { /* ignore (certains navigateurs refusent en file://) */ }
}

function demarrer() {
  params = new URLSearchParams(location.search);

  // ?reset=1 : efface tout (pour tester)
  if (params.get("reset") === "1") {
    try {
      localStorage.removeItem(CLE_STOCKAGE);
      localStorage.removeItem(ANCIENNE_CLE);
    } catch (e) { /* ignore */ }
    nettoyerUrl(["reset"]);
  }
  etat = lireEtat() || reprendreAncien();
  // Choix trop ancien : on redemande.
  if (etat.mesure && (!etat.mesureDate || ecartJours(etat.mesureDate, aujourdhui()) > DUREE_CHOIX)) {
    etat.mesure = null;
    etat.mesureDate = null;
  }

  // ?src=xxx : canal d'arrivee. ?src=ami : plus aucune mesure, jamais.
  const brut = params.get("src");
  if (brut) {
    const s = nettoyerSrc(brut);
    if (s === "ami") etat.ami = true;
    else if (s) srcArrivee = s;
  }

  if (etat.mesure === "oui" && !etat.src && srcArrivee) etat.src = srcArrivee;

  if (!etat.first) etat.first = aujourdhui();

  // Langue : choix enregistre, sinon langue du navigateur
  const nav = (navigator.language || "fr").toLowerCase();
  langue = etat.lang || (nav.indexOf("fr") === 0 ? "fr" : "en");
  sauver();

  jour = calculerJour();

  window.addEventListener("online", envoyerAttente);
  demarrerMesure();                     // ne fait rien sans accord

  // Branchements des boutons
  document.getElementById("langue").addEventListener("change", function (ev) {
    langue = ev.target.value;
    etat.lang = langue;
    sauver();
    rendreTout();
  });
  brancherGlissement();
  document.getElementById("btn-effacer").addEventListener("click", effacer);
  document.getElementById("btn-suivant").addEventListener("click", puzzleSuivant);
  document.getElementById("btn-fin").addEventListener("click", function () { vue = "fin"; rendreTout(); });
  document.getElementById("btn-retour").addEventListener("click", function () { aller(0); });
  OFFRES.forEach(function (id) {
    document.getElementById("btn-offre-" + id).addEventListener("click", function () { choisirOffre(id); });
  });
  document.getElementById("btn-mail").addEventListener("click", function () {
    document.getElementById("zone-mail").hidden = false;
    montrerFormulaire();
  });
  window.addEventListener("message", surMessage);
  document.getElementById("btn-mesure-oui").addEventListener("click", function () { choisirMesure(true); });
  document.getElementById("btn-mesure-non").addEventListener("click", function () { choisirMesure(false); });
  document.getElementById("btn-choix").addEventListener("click", function () {
    choisirMesure(etat.mesure !== "oui");
  });

  // Les liens "Confidentialite" ouvrent la section depliable
  const conf = document.getElementById("confidentialite");
  document.querySelectorAll('a[href="#confidentialite"]').forEach(function (a) {
    a.addEventListener("click", function () { conf.open = true; });
  });
  if (location.hash === "#confidentialite") conf.open = true;

  // Premier puzzle non resolu du jour ; si tout est fait : ecran de fin
  const liste = puzzlesDuJour();
  courant = 0;
  for (let k = 0; k < liste.length; k++) {
    if (!estResolu(liste[k])) { courant = k; break; }
  }
  vue = toutResolu() ? "fin" : "puzzle";
  rendreTout();
  surveillerOffres();
}

document.addEventListener("DOMContentLoaded", demarrer);
