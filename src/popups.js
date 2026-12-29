import * as inPage from './in-page.js';

/** Declining comes first because it changes the page the least. Accepting is the last resort. */
const CLOSING_WORDS = [
  /reject|declin|refuse|deny|disagree|no,? thank|not now|(necessary|essential)( cookies)? only|only (the )?(strictly )?(necessary|essential|required)|continue without/i,
  /odrzu|nie zgadzam|tylko niezb|nie,? dzięk|nie teraz|ablehn|nur (notwendig|erforderlich|essen)|nein,? danke|refuser|continuer sans|non,? merci/i,
  /rechaz|solo (las )?necesarias|no,? gracias|rifiut|solo (i )?(cookie )?necessari|no,? grazie|weiger|alleen (noodzakelijk|functione)|nee,? (bedankt|dank)|recusar|rejeitar/i,
  /avvis|avböj|(endast|bara) nödvändiga|afvis|kun nødvendige|hylkää|vain välttämät|odmítn|odmietn|elutasít|respinge/i,
  /^[x×✕✖✗⨯]$|\bclose\b|dismiss|zamknij|schlie(ß|ss)en|fermer|cerrar|chiudi|sluiten|fechar|stäng|^luk|sulje|zavřít|zavrieť|bezár|închide/i,
  /accept|\bagree|allow|got it|^ok(ay)?$|understand|akcept|zgadzam|zezw[oó]l|rozumiem|akzeptier|zustimm|einverstanden|verstanden|acept|accett|akkoord|aceitar|godkän|godkend|godta|hyväksy|přijm|souhlas|prija|súhlas|elfogad/i,
  /^(yes|enter|continue|tak|dalej|wejdź|ja|weiter|oui|entrer|s[ií]|sim|continuar|continua|doorgaan)\b/i,
  /^(no|nie|nein|non|nee|não|nej|nei|ei|ne|nem)$/i,
];
const MAX_BUTTONS_TO_TRY = 4;
const TIME_TO_CLOSE = 800;

/** The popup that all of these stops are in, or null. */
export async function popupAround(page, stops) {
  if (!stops.length) return null;
  const outer = stops.map((stop) => stop.frames[0] ?? stop.handle);
  const handle = (await page.evaluateHandle(inPage.findPopup, outer)).asElement();
  return handle && describePopup(handle);
}

export async function describePopup(handle) {
  return { handle, name: await handle.evaluate(inPage.nameOfPopup), selector: await handle.evaluate(inPage.selectorOf) };
}

/**
 * Gets a popup out of the way as a keyboard user would: Escape, then one of its own buttons with Enter.
 * If nothing works, the popup is taken off the page. Returns how it was closed, or null when a button led to another page.
 */
export async function closePopup(page, popup, stops, { mayPressButtons }) {
  const url = page.url();
  const isClosed = async (button) => {
    await page.waitForTimeout(TIME_TO_CLOSE);
    await page.waitForLoadState('load');
    const isGone = (handle) => handle.evaluate(inPage.isGone).catch(() => true); // The page was loaded again.
    return (await isGone(popup)) || Boolean(button && (await isGone(button)));
  };

  if (await isClosed()) return { how: 'Escape' };
  await page.keyboard.press('Escape');
  if (await isClosed()) return { how: 'Escape' };

  const buttons = mayPressButtons ? await findClosingButtons(popup, stops) : [];
  for (const { handle, name } of buttons.slice(0, MAX_BUTTONS_TO_TRY)) {
    for (const how of ['Enter', 'click']) {
      try {
        if (how === 'click') await handle.click({ timeout: 2000 });
        else {
          await handle.focus();
          await page.keyboard.press('Enter');
        }
      } catch {
        continue; // Covered by something else, or gone.
      }
      const closed = await isClosed(handle);
      if (withoutHash(page.url()) !== withoutHash(url)) {
        await page.goto(url, { waitUntil: 'load' });
        return null;
      }
      if (closed) return { how, button: name };
    }
  }
  await popup.evaluate(inPage.takeAway);
  return { how: 'removed' };
}

const withoutHash = (url) => url.split('#')[0];

async function findClosingButtons(popup, stops) {
  // Those in frames are known only from walking through them.
  const inFrames = stops.filter((stop) => stop.frames.length).map((stop) => stop.handle);
  const all = await popup.evaluateHandle(inPage.findButtons);
  const inPopup = [...(await all.getProperties()).values()].map((value) => value.asElement()).filter(Boolean);
  const ranked = [];
  for (const handle of [...inPopup, ...inFrames]) {
    const { name, role, hint } = await handle.evaluate(inPage.describeButton);
    if (!role) continue;
    const rank = CLOSING_WORDS.findIndex((words) => words.test(name || hint));
    if (rank >= 0) ranked.push({ handle, name: name || hint, rank });
  }
  return ranked.sort((a, b) => a.rank - b.rank);
}
