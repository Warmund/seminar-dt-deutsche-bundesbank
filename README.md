# WZ-Validierung

## Lokal starten

Docker Desktop (mit Compose) installieren und starten, dann im Projektverzeichnis ausführen:

```sh
docker compose up --build
```

Das Dashboard ist unter http://localhost:5173 erreichbar, die interaktive API-Dokumentation unter http://localhost:8000/docs. PostgreSQL speichert Daten im Docker-Volume `postgres_data`. Das Schema wird beim ersten Anlegen des Datenbank-Volumes initialisiert; spätere Schemaänderungen benötigen eine Migration.

Das Backend bietet Endpunkte für Fälle und zugeordnete Prüfentscheidungen. Nach der Anmeldung zeigt die Oberfläche den shadcn-Block dashboard-01 mit gekennzeichneten Beispieldaten; diese sind nicht mit der Fälle-API verbunden und Änderungen werden nicht gespeichert. Die API schützt die Falldaten durch eine Anmeldung und ist ausschließlich für die lokale Entwicklung vorgesehen; die Docker-Ports sind an localhost gebunden. Für einen öffentlichen Betrieb müssen Zugangsschutz und sichere Datenbankzugänge eingerichtet werden.

## Entwicklung und Tests

Das Frontend kann separat mit `cd frontend`, `npm install` und `npm run dev` gestartet werden. Das Backend benötigt Python 3.13, die Abhängigkeiten aus `backend/requirements.txt`, eine PostgreSQL-Datenbank mit dem Schema aus `backend/schema.sql` und die Umgebungsvariable `DATABASE_URL`. Im Backend-Verzeichnis startet `uvicorn main:app --reload` den Server.

Für Backend-Tests `backend/requirements-test.txt` installieren und im Backend-Verzeichnis `pytest` ausführen. Mit `TEST_DATABASE_URL` auf eine separate PostgreSQL-Testdatenbank wird zusätzlich der Integrationstest ausgeführt; er legt das Schema bei Bedarf an und entfernt seine Testdaten.

GitHub Actions führt Linting, den TypeScript- und Vite-Build, die Frontend-Tests, pytest mit PostgreSQL und den Playwright-Test bei Pull Requests gegen `main` sowie bei Pushes auf `main` aus.

Für den lokalen Browsertest die Backend-Testabhängigkeiten installieren und `TEST_DATABASE_URL` auf eine leere, entbehrliche PostgreSQL-Datenbank namens `wz_ci` setzen. Im Verzeichnis `frontend` nacheinander `npm ci`, `npm run build`, `npx playwright install chromium` und `npx playwright test` ausführen. Playwright startet FastAPI und Vite auf den Ports 8000 und 5173. Der Test legt synthetische Studiendaten in der Testdatenbank an.

## Anmeldung im Forschungsprototyp

Bei einem bereits vorhandenen Datenbank-Volume zunächst die neuen Tabellen anlegen (bestehende Daten bleiben erhalten):

```sh
docker compose exec -T db psql -U wz -d wz < backend/schema.sql
```

Nach `docker compose up --build -d` ein persönliches Konto interaktiv anlegen:

```sh
docker compose exec backend python create_user.py
```

Der Benutzername und ein Passwort mit mindestens 12 Zeichen werden abgefragt; das Passwort wird nicht in der Shell-History gespeichert. Danach unter http://localhost:5173 anmelden. Es gibt keine öffentliche Registrierung oder Passwort-Zurücksetzung. Beim lokalen Betrieb gilt `APP_ORIGIN=http://localhost:5173`; bei einer anderen Adresse muss der vollständige Browser-Origin im Backend passend gesetzt werden. Für HTTPS muss außerdem `COOKIE_SECURE=true` gesetzt sein. Die Compose-Konfiguration ist nur für lokale Entwicklung vorgesehen. Ein vorgeschalteter Proxy kann dazu führen, dass sich Benutzer das Limit für Anmeldeversuche teilen. Für öffentlichen Betrieb sind sichere Infrastruktur, Zugriffskontrollen und eine Sicherheitsprüfung erforderlich.

Unter „Profil“ lässt sich das eigene Passwort mit dem aktuellen Passwort ändern (mindestens 12 Zeichen). Andere Sitzungen werden dabei abgemeldet. Im Admin-Panel können Administratoren Nutzer anlegen, Administratorrechte vergeben oder entziehen und Konten sperren oder wieder aktivieren. Das eigene Administratorkonto kann dort nicht gesperrt oder herabgestuft werden. Gesperrte Konten verlieren ihre bestehenden Sitzungen.

## MONETA-Import

Auf der Seite **Moneta** die Datei `MONETA_extended.json` auswählen. Optional gleichzeitig alle PNG-Dateien aus `images/osm` und `images/satellite` in den beiden getrennten Bildfeldern markieren. Bildnamen müssen dem Moneta-Export entsprechen, zum Beispiel `way_123.png`. Bilder lassen sich später separat ergänzen. Pro Bild bzw. einzelnem JSON-Datenpunkt sind 3 MB erlaubt, die JSON-Datei insgesamt bis 100 MB. Die Oberfläche teilt den Import in einzelne Anfragen auf.

PostgreSQL speichert die Datensätze in `moneta_records`: OSM-Typ und ID bilden gemeinsam den Schlüssel, Name und NACE-Abschnitt sind separat suchbar, alle Originalfelder und Quellen bleiben in JSONB erhalten. `moneta_images` enthält die Bildzuordnungen und privaten Objektschlüssel, getrennt nach `osm` und `satellite`. PNG-Dateien liegen im Object Storage; alte BYTEA-Einträge bleiben während einer Migration lesbar. Alle angemeldeten Projektbenutzer sehen dieselben Daten. Wiederholte Imports aktualisieren vorhandene Datensätze und ausgewählte Bilder; nicht erneut hochgeladene Bilder bleiben erhalten. Es werden keine fremden URLs abgerufen und keine KI-Aufrufe ausgeführt.

Jede einzelne Anfrage wird unabhängig gespeichert. Bei einem Fehler bleibt der bereits erfolgreiche Teil erhalten; die Oberfläche zeigt die Anzahl an. Derselbe Import kann wiederholt werden. Vorhandene Installationen müssen `backend/schema.sql` einmal ausführen, um die neuen Tabellen anzulegen. Die Bilder werden im privaten Neon Object Storage gespeichert.

Die Übersicht bietet Suche, Seitenwechsel, Bildstatus und Details mit dem vollständigen Quelldatensatz sowie den hochgeladenen Bildern. Die importierte `category` ist eine NACE-Referenzklasse, keine neue Modellvorhersage.

### Umstellung auf privaten Object Storage

Die vorbereitete Object-Storage-Anbindung benötigt im Backend `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` und `MONETA_IMAGE_BUCKET`. Der Bucket muss privat sein; Zugangsdaten dürfen nicht ins Frontend. Neue Bilder werden als unveränderliche Objekte gespeichert. Die Datenbank hält nur den Objektschlüssel; der authentifizierte Bild-Endpunkt erzeugt einen fünf Minuten gültigen Download-Link. Alte BYTEA-Bilder bleiben während der Umstellung weiterhin abrufbar.

Reihenfolge: privaten Bucket und Zugangsdaten einrichten, `schema.sql` anwenden, Backend mit Storage-Konfiguration veröffentlichen, dann `python migrate_images.py` mit derselben Datenbank- und Storage-Konfiguration ausführen. Die Migration überträgt jeweils ein bestehendes Bild, lädt es zur SHA-256-Prüfung zurück und ersetzt erst nach erfolgreicher Prüfung die BYTEA-Daten durch den Objektschlüssel. Fortschritt wird pro Bild gespeichert; ein abgebrochener Lauf kann erneut gestartet werden. Fehlschläge lassen die ursprünglichen Daten erhalten. Neue Uploads ohne Storage-Konfiguration werden mit 503 abgewiesen. Nicht mehr verwendete Objekte nach Bildersetzungen werden vorerst nicht automatisch gelöscht.

Der Bildspeicher liegt im separaten Neon-Free-Projekt `moneta-images` (`lingering-lab-78352541`, Region Frankfurt), Branch `main` (`br-purple-bird-ba8fr0cb`), privater Bucket `moneta-images`. Die über Vercel verwaltete PostgreSQL-Datenbank bleibt im bisherigen Projekt. Beide Dienste werden ausschließlich serverseitig verbunden.

### OpenAI-Klassifizierung

Lokaler Schlüssel in `.env` im Projekt-Hauptordner (siehe `.env.example`):
`OPENAI_API_KEY` und optional `OPENAI_MODEL` (Standard: `gpt-6-luna`).
Die Datei ist von Git ausgeschlossen und wird nur vom Backend geladen.
Auf Vercel dieselben Variablen im **Backend-Projekt** setzen, den Key als Secret;
anschließend das Backend neu deployen. Niemals `VITE_` für den Key verwenden.

Auf „Klassifizierung“ Unternehmen und Quellen auswählen und kostenpflichtig starten.
Pro Unternehmen erfolgt ein Responses-Aufruf ohne automatische Wiederholung,
mit höchstens 24.000 Zeichen aus einer begrenzten Auswahl an OSM-Tags und
angereicherten Texten sowie optional den vorhandenen Karten-/Satellitenbildern.
Referenzklasse und Importhistorie werden nicht an das Modell übermittelt.
Die Ausgabe verwendet das NACE-Abschnittsschema A–U des MONETA-Repositories
oder `UNK` bei fehlenden Belegen. Dies ist keine detaillierte WZ-Klassifikation.
`nace_sections.json` übernimmt die Abschnittsbezeichnungen aus MONETA (`constants.py`, MIT).
Begründung und Unsicherheiten sind Modellangaben, keine kalibrierte Konfidenz.
Ergebnisse bleiben aktuell im Seitenzustand und werden nicht dauerhaft gespeichert.
Beim ersten Fehler stoppt der Durchlauf; bereits erhaltene Ergebnisse bleiben sichtbar.
„Stoppen“ beendet den Durchlauf nach dem aktuellen API-Aufruf.
OpenAI wird mit `store=False` aufgerufen; dies ersetzt keine Prüfung der
Datenaufbewahrungseinstellungen des OpenAI-Projekts.

### Gespeicherte Klassifizierungsläufe

„Klassifizierung“ öffnet die eigenen Läufe mit getrennten Detailseiten. Unter
„Neuer Lauf“ werden Name, Quellen und bis zu 1.000 ausgewählte Unternehmen
festgehalten. Das Anlegen selbst löst keine OpenAI-Anfragen aus.
PostgreSQL speichert pro Lauf Modell-ID, vollständigen Prompt, Quellenoptionen
und je Unternehmen Name, Referenz, begrenzte Texte sowie unveränderliche
Object-Storage-Bildschlüssel als Momentaufnahme. Spätere Datenimporte ändern
diese Eingaben nicht. Referenz und bisherige Ergebnisse gehen nicht an das Modell.
Bildobjekte, auf die Läufe verweisen, müssen bei künftigen Bereinigungen erhalten bleiben.

Der Start verarbeitet offene Einträge nacheinander im geöffneten Browser.
Jedes Ergebnis inklusive Begründung, Unsicherheit, tatsächlicher Modell-ID,
Quellenstatus und Tokenverbrauch wird sofort separat gespeichert. Ein Lauf
ist nur für seinen Ersteller sichtbar. Beim Seitenwechsel stoppt die Schleife
nach dem aktuellen Aufruf; es gibt noch keinen Hintergrund-Worker.
Fertige Einträge werden beim Fortsetzen nicht erneut angefragt. Fehler und
über fünf Minuten unterbrochene Anfragen benötigen einen ausdrücklich bestätigten
Neuversuch, der erneut Kosten verursachen kann. Eine Sperre verhindert gleichzeitige
API-Aufrufe innerhalb desselben Laufs. Frühere, ausschließlich im Seitenzustand
vorhandene Ergebnisse können nicht nachträglich wiederhergestellt werden.

### MONETA-Verfahren

Neue Läufe bieten **Zero-Shot** (ein Modellaufruf pro Unternehmen) und
**Multi-Turn** (ein Hinweisaufruf je vorhandener Modalität, dann eine abschließende
textbasierte Klassifizierung aus Hinweisen und Name). Multi-Turn verwendet wie
MONETA alle verfügbaren Quellen: OSM, Satellit, Wikidata, Wikipedia, Website.
Fehlende Quellen werden ausgelassen. Zero-Shot erlaubt eine Quellenauswahl bis
hin zur reinen Namensbaseline. Originale MONETA-Prompts und NACE-Beschreibungen
sind unter MIT in `backend/moneta_prompts.json` übernommen, mit Lizenz in
`backend/LICENSE.moneta`. Simple enthält Titel/Codes, Extended ergänzt Beschreibungen,
Ein- und Ausschlüsse. Die gespeicherten Prompts dokumentieren den verwendeten Stand.

OpenAI-Anpassungen: strukturiertes Ergebnis mit deutschen Begründungen statt
MONETAs LLM_RESPONSE/EXPLANATION, Schutz vor Anweisungen aus Quelltexten,
maximal 6.000 Zeichen je Textquelle und Bilder mit `detail=low`.
Nicht angereicherte Links/QIDs/Wikipedia-Verweise werden als fehlender Text
behandelt und nicht online aufgelöst. OSM-Tags über den Namen hinaus werden in
neuen Läufen nicht als zusätzliche Features eingespeist. Diese Anpassungen und
das andere Modell verhindern eine exakte Reproduktion der lokalen Paper-Ergebnisse.

Jeder Hinweisaufruf wird unmittelbar mit Modell und Tokenverbrauch in PostgreSQL
gespeichert. Ein HTTP-Aufruf verarbeitet nur einen Hinweisschritt oder die finale
Klassifizierung, damit Serverless-Laufzeitgrenzen nicht über sechs Modellaufrufe
hinweg überschritten werden. Fortsetzen verwendet gespeicherte Hinweise wieder;
Hinweise werden nicht zwischen unabhängigen Läufen geteilt. Nach einem Fehler
wird nur der fehlgeschlagene Schritt ausdrücklich wiederholt. Der Schlussaufruf
sieht ausschließlich Hinweise und Name, keine Originaltexte, Bilder oder Referenz.
Die Ergebnisdetails zeigen Hinweise und getrennte Tokenzahlen für Hinweisanalysen
und Schlussklassifizierung.
Bestehende Läufe behalten ihr bisheriges Verfahren (`legacy`), Prompts und Eingaben.

### Auswahl nach Anzahl und Klassen

Neue Läufe wählen Datenpunkte über eine Gesamtanzahl (1–1.000) und einen
Mehrfachfilter für NACE-Abschnitte A–U. Die Oberfläche zeigt die aktuelle
Verfügbarkeit je Klasse. Die Anzahl gilt insgesamt, nicht je Klasse;
es erfolgt keine Quotierung oder Zufallsstichprobe. Das Backend wählt passende
Datensätze stabil nach OSM-Typ und numerischer OSM-ID. Bei zu wenigen Treffern
wird der Lauf nicht angelegt. Kriterien und konkrete Eingaben werden gemeinsam
im Lauf gespeichert. Klassenfilter werden nicht an das Modell übermittelt.
Die Bildverweise werden gebündelt gelesen und Einträge gesammelt geschrieben,
damit auch größere Auswahlen ohne einzelne Browseranfragen angelegt werden.

### Modellauswahl

Beim Anlegen eines Laufs kann zwischen `gpt-5-mini`, `gpt-6-luna`, `gpt-6.1-terra` und dem konfigurierten Jev-Modell
gewählt werden. Das Backend akzeptiert nur diese unterstützten IDs für neue Läufe
und speichert die Wahl im Lauf. Alle Hinweise und die Schlussklassifizierung
verwenden anschließend diese gespeicherte ID. Bestehende Läufe behalten ihr
Modell; `OPENAI_MODEL` ist nur noch der Standard für API-Anfragen ohne Auswahl.
Die Zugriffsmöglichkeit auf ein Modell hängt zusätzlich vom OpenAI-Projekt ab. OpenAI kündigt die Abschaltung von GPT-5 Mini für den 11. Dezember 2026 an.

### Jev über OpenCode

Zusätzlich in der lokalen `.env`: `OPENCODE_API_KEY` und
`OPENCODE_JEV_MODEL=jev-1.13` (alternativ `jev-1.13-free`). Auf Vercel beide
Variablen nur im Backend-Projekt setzen, den Key als Secret. Die Oberfläche
bietet das konfigurierte Jev-Modell neben den GPT-Modellen an.

Jev verwendet die OpenCode-System-One-API statt OpenAI Responses. Eine Choice-Frage
enthält bei neuen Läufen die 21 NACE-Abschnitte ohne UNK; Simple/Extended steuert die Beschreibung
der Kriterien. Die Konfidenz dient zur Auswahl manueller Prüffälle. Bereits angelegte
Läufe behalten ihre gespeicherte Auswahl einschließlich UNK. Name, ausgewählte Quelltexte und optionale Bilder sind der State.
Referenz und Klassenfilter werden nicht übermittelt. Bilder werden serverseitig
aus dem privaten Speicher gelesen und als PNG-Assets übertragen; diese Jev-Funktion
ist laut TypeSafe experimentell. Quelle und Format:
https://opencode.ai/docs/console/models/#jev und https://docs.typesafe.ai/images

Jev liefert keine freien Begründungen oder MONETA-Hinweise. Deshalb ist ausschließlich
das direkte Zero-Shot-Verfahren verfügbar, als Choice-Adaption des Klassifizierungsziels.
Es ist keine identische Reproduktion des generativen MONETA-Prompts.
Klassenwahrscheinlichkeiten und Konfidenz werden unverändert im Lauf gespeichert;
die Detailansicht zeigt die fünf höchsten Wahrscheinlichkeiten. Leere Begründungsfelder
werden nicht durch erfundene Texte gefüllt. Fehlertexte enthalten keine Provider-Rohantworten
oder Zugangsdaten, und es gibt keine automatischen Wiederholungen.

### Textaufbereitung für Jev

Neue Jev-Läufe bereiten Quelltexte vor dem 6.000-Zeichen-Limit auf (`jev-text-v1`).
Die Verarbeitung entfernt erkennbare eigenständige Navigations-/Consent-Texte,
normalisiert Leerzeichen und entfernt Wiederholungen. Tätigkeits- und
Produkt-/Dienstleistungsbeschreibungen werden anhand sprachlicher Merkmale
priorisiert; ausgewählte Passagen bleiben in ihrer ursprünglichen Reihenfolge.
Auch Passagen nach den ersten 6.000 Zeichen können dadurch aufgenommen werden.
Für Wikidata-JSON mit `label`/`claims` werden wirtschaftlich relevante Properties
vor anderen Claims aufgenommen. Es werden keine Inhalte generiert oder Webseiten
nachgeladen und keine zusätzlichen API-Aufrufe ausgelöst.

Dies ist eine heuristische Auswahl, kein vollständiger semantischer Extraktor:
Nicht erkannte Boilerplate kann erhalten bleiben und relevante Passagen können
weiterhin fehlen. Die Accuracy-Verbesserung muss separat gemessen werden.
Originaldaten und bestehende Lauf-Snapshots bleiben unverändert. GPT-Läufe nutzen
weiterhin ihre bisherige Textaufbereitung. Neue Jev-Snapshots speichern die
Verarbeitungsversion und die tatsächlich ausgewählten Texte.

### Konfidenz und Analyse

Neue OpenAI-Klassifizierungsläufe fragen eine verbalisierte Selbsteinschätzung zwischen 0 und 1 ab und speichern sie mit dem Ergebnis. Es handelt sich nicht um eine gemessene Wahrscheinlichkeit; ihre Kalibrierung muss anhand von Referenzdaten überprüft werden. Ältere Läufe bleiben unverändert und besitzen gegebenenfalls keinen numerischen Wert.

Unter „Analyse“ können eigene gespeicherte Läufe oder eine JSON-Datei mit `items` beziehungsweise einer Liste geladen werden. Ein einfaches Eintragsformat ist `{"reference":"G","prediction":"G","confidence":0.8,"confidence_method":"verbalized"}`. Das ursprüngliche MONETA-Format mit `category` und `llm_response` wird ebenfalls gelesen. Ungültige oder unvollständige Einträge werden ausgelassen; fehlende oder ungültige Konfidenzwerte werden nicht ersetzt. Unterschiedliche Konfidenzmethoden müssen getrennt analysiert werden.

Die Seite zeigt Accuracy, ECE über zehn gleich breite Intervalle und AUROC zur Unterscheidung richtiger und falscher Vorhersagen. Für die Schwellenwertanalyse werden Datenpunkt-IDs reproduzierbar ungefähr 70:30 aufgeteilt; ohne ID wird die Reihenfolge verwendet. Fehlende Konfidenz und UNK-Vorhersagen zählen immer zur manuellen Prüfung. Ein Kalibrierungsdiagramm stellt mittlere Konfidenz und Trefferquote gegenüber; die Verwechslungsmatrix zeigt Referenzklassen und Vorhersagen als Fallzahlen. Die angezeigte automatische Accuracy bewertet nur die automatisch angenommenen Fälle; tatsächliche Ergebnisse menschlicher Prüfungen sind nicht enthalten. Die Überprüfungsmenge sollte erst nach Festlegung des Schwellenwerts betrachtet werden; wiederholtes Anpassen anhand dieser Menge verzerrt die Bewertung. Die Nutzerstudie mit menschlichen Entscheidungen, Bearbeitungszeit und Rückfragen ist noch nicht angebunden.

### Perplexity Decider über Vercel AI Gateway

`VERCEL_API_KEY` in der lokalen `.env` und als Secret im Vercel-Backend-Projekt setzen. `perplexity/pplx-decider-v1.2` wird über die TypeSafe-kompatible AI-Gateway-Schnittstelle als Zero-Shot-Klassifikator mit denselben NACE-Kriterien wie Jev aufgerufen. Bilder werden als PNG-Daten eingebettet und auf höchstens 1400 × 1400 Pixel verkleinert. Der vom Anbieter berechnete `confidence`-Wert beschreibt die Konzentration der Klassenverteilung; er ist keine direkte Trefferwahrscheinlichkeit. Die Rohwahrscheinlichkeiten und Konfidenzmethode werden gespeichert.

### Uni Mainz

`UNI_MAINZ_API_KEY` in der lokalen `.env` und als Secret im Vercel-Backend setzen. Die Modellauswahl lädt die aktuell verfügbaren DeepSeek- und Qwen-Chatmodelle über das Modellverzeichnis der Universität. Zero-Shot und Multi-Turn verwenden die Uni-Mainz-Chat-API; Bilder werden als Daten übermittelt. Modelle und Verfügbarkeit können sich ändern. Kosten werden nicht geschätzt, solange kein verbindlicher Tarif hinterlegt ist.

## Nutzerstudie

Administratoren finden im Menü unter **Nutzerstudie** die Bereiche Fallsets, Testläufe und Auswertung. Eine Moderationsanleitung steht in `docs/nutzerstudie.md`.

**Fallsets.** Ein Fallset besteht aus frei gewählten, abgeschlossenen Fällen eines Klassifikationslaufs (1 bis 50, Studienvorschlag: 10). Die Kriterien aus dem Studienvorschlag (Fälle unter der Konfidenzschwelle, richtig/falsch im Verhältnis des Laufs, verteilt über die Konfidenz, mehrere NACE-Abschnitte) werden nur als Kennzahlen und als optionaler Vorschlag angezeigt, nicht erzwungen. Mit dem ersten Testlauf wird die Fallauswahl festgeschrieben. Änderungen erfolgen über eine Kopie. Ein Klassifikationslauf, auf den ein Fallset verweist, kann nicht gelöscht werden.

**Willkommenstext.** Jedes Fallset zeigt vor dem Start den Text für den Pretest (Standard) oder für den Workshop. Beide Fassungen stehen in `frontend/src/lib/study-i18n.ts` und folgen dem Studiendesign vom 19.12.2026.

**Fallpaare.** Mit der Reihenfolge „Rotationsschema mit Fallpaaren“ bilden der 1. und 2. ausgewählte Fall ein Paar, der 3. und 4. das nächste usw. (jeweils zuerst der Fall mit richtigem Vorschlag). Die Fälle eines Paares liegen immer eine halbe Sitzung auseinander. Bei 8 Fällen entspricht das Tabelle 4 im Studiendesign.

**Webseitentexte.** Beim Speichern eines Fallsets wird die Gliederung der Quelltexte einmal pro Fall und Klassifikationslauf vorbereitet. Dabei können Modellkosten entstehen. Bereits gespeicherte Gliederungen werden wiederverwendet, auch wenn ein Speicherversuch unterbrochen wurde. Die Studienansicht lädt den gegliederten Originaltext direkt mit dem Fall. Die Sprache bleibt erhalten. Die Studienansicht blendet erkennbare Menüs, Social-Media-Links und Bedienelemente der Webseite aus. Der ursprüngliche Text bleibt gespeichert.

**2×2-Design.** Im Fallset lässt sich je Fall eine Schwierigkeit (einfach/schwierig) festlegen. Zusammen mit der Richtigkeit des LLM-Vorschlags ergibt das die vier Zellen des Designs; die Auswertung zeigt Genauigkeit, erkannte und übernommene Fehler, Zeit, Rückfragen und Sicherheit je Zelle, der CSV-Export enthält die Spalten `difficulty` und `cell`. Die Schwierigkeit betrifft nur die Auswertung und bleibt deshalb auch nach echten Testläufen änderbar.

**Testläufe.** Ein Testlauf gehört zu einem Fallset und einem Teilnehmercode (z. B. P01; keine Namen). Beim Anlegen wird ein Zugangscode (z. B. `K7QM-3XRA`) erzeugt, den Administratoren in der Übersicht jederzeit mit Link wieder anzeigen können. Alternativ gibt es **Mehrfach-Codes**: Jede Person, die einen solchen Code eingibt, startet automatisch einen eigenen Testlauf mit dem nächsten freien Teilnehmercode (P01, P02 …). Mehrfach-Codes lassen sich deaktivieren oder löschen; bereits gestartete Testläufe bleiben erhalten. Wer das Browserfenster schließt, setzt im selben Browser 6 Stunden lang fort; wer den Mehrfach-Code in einem anderen Browser erneut eingibt, beginnt einen neuen Testlauf. Teilnehmende öffnen `/#study` und melden sich nur mit diesem Code an. Das Studien-Cookie (`wz_study`, Pfad `/api/study`, 6 Stunden) berechtigt ausschließlich für die Teilnehmer-Endpunkte dieses einen Testlaufs. Alle Testläufe eines Fallsets sehen dieselben Fälle, Vorschläge, Konfidenzen und Begründungen; die Reihenfolge legt das Fallset fest: entweder zufällig je Testlauf oder als **ausbalanciertes Rotierschema** (Williams-Design). Beim Rotierschema erhält der Teilnehmercode P01 die erste Reihenfolge, P02 die zweite usw.; jeder Fall steht gleich oft an jeder Position und folgt jedem anderen Fall gleich oft (bei ungerader Fallzahl über doppelt so viele Reihenfolgen). Nach der letzten Reihenfolge beginnt das Schema von vorn; Codes ohne Zahl erhalten die nächste Reihenfolge nach Anzahl der bisherigen Testläufe. Die Reihenfolgen stehen im Fallset-Editor, die vergebene Nummer im Testlauf (`study_sessions.order_index`). Sprache (Deutsch/Englisch) wird je Testlauf gewählt und gilt für Oberfläche, Fragebogen und Antworten auf Rückfragen; Quelltexte und gespeicherte Modellbegründungen bleiben in ihrer Originalsprache. Referenzklassen und Auswertungen werden an Teilnehmende nie ausgeliefert. Fehlversuche bei der Codeeingabe werden wie beim Login begrenzt (30 je 15 Minuten); hinter einem Proxy teilen sich alle Teilnehmenden dieses Limit.

**Ablauf und Messung.** Nach der Einwilligung und „Studie starten“ bearbeiten Teilnehmende die offenen Fälle in beliebiger Reihenfolge. Mit dem Speichern endet die Bearbeitungszeit des Falls. Die Entscheidung ist endgültig und die Seite öffnet den nächsten offenen Fall. Pro Fall gilt: Vorschlag bestätigen oder eine andere Klasse wählen, Sicherheit 1 bis 5, nützlichste Quellen (Mehrfachauswahl, Pflicht), Begründung (Pflicht), optional Rückfragen im Chat „KI-Assistent“ (höchstens 10 je Fall, gleiche Logik wie in der Prüfstation). Antworten und Modellbegründungen werden als einfaches Markdown dargestellt (Fett, Kursiv, Listen, keine HTML-Ausgabe); der Reiter „Hinweise“ erscheint nur, wenn der Fall Hinweise enthält. Die Bearbeitungszeit wird ausschließlich serverseitig gemessen und nicht angezeigt: Ein Intervall beginnt, wenn ein Fall angezeigt wird, und endet beim Wechsel auf einen anderen Fall, beim Verlassen des Tabs, beim Abschluss oder Abbruch. Die Zeit je Fall ist die Summe dieser Intervalle. Jedes Ereignis wird mit Zeitstempel in `study_events` protokolliert. Nach „Fälle abschließen“ folgt der Fragebogen: 14 Fragen in vier Blöcken zu Beanspruchung (Raw NASA-TLX), Zusammenarbeit mit der KI, Vorwissen und offenen Rückmeldungen. Beim Weitergehen wird der jeweilige Block gespeichert. Der Begrüßungstext steht in `frontend/src/lib/study-i18n.ts` (`INTRO`).

**Auswertung.** Ausgewertet werden Testläufe mit abgeschlossener Fallbearbeitung. Die Seite zeigt beschreibend: Genauigkeit getrennt nach richtigem und falschem LLM-Vorschlag (Fehler erkannt, übernommen oder falsch korrigiert; richtige Vorschläge bestätigt oder verschlechtert), Bearbeitungszeit und Rückfragen je Fall nach Richtigkeit des Vorschlags und nach Konfidenzbereich, die Sicherheit auf 0 bis 1 umgerechnet und getrennt nach richtiger und falscher Endentscheidung (Si et al., 2024), Kennzahlen je Fall und je Testlauf sowie die Fragebogenwerte. Die nützlichsten Quellen je Fall stehen in den Details eines Testlaufs und im CSV-Export in der Spalte `useful_sources` (`web`, `map_images`, `osm`, `ai`, `chat`, `none`, getrennt durch Semikolon; leer bei Entscheidungen vor Einführung der Frage). Exporte: Entscheidungen und Fragebogen als CSV (UTF-8 mit BOM für Excel) sowie alle Daten inklusive Ereignisprotokoll als JSON. Abbrechen sperrt den Zugang sofort, Löschen entfernt alle Daten eines Testlaufs (z. B. bei Widerruf der Einwilligung).

**Bestehende Installationen** brauchen keine manuelle Migration: Fehlen die Tabellen (`study_…`) oder neuere Spalten, führt das Backend beim ersten Aufruf eines Studien-Endpunkts den idempotenten Studienteil von `backend/schema.sql` aus. Alternativ kann `schema.sql` wie gewohnt einmal ausgeführt werden. Bilder werden wie in der Prüfstation über kurzlebige Links aus dem Object Storage geladen; der Browser der Teilnehmenden muss diesen Speicher erreichen können.
