# J.A.R.V.I.S. — povijest razvoja po verzijama

Sastavljeno 14. 12. 2026. iz povijesti izmjena na GitHubu (repozitorij `jadrankounetic/jarvis`, grana `main`, 80 izmjena od 5. 5. 2026.). Trenutna verzija: **15.34**.

## Ukratko: što je Jarvis

- Glasovni asistent na hrvatskom, sve u jednoj datoteci `index.html` (HTML + CSS + JavaScript, bez build koraka), objavljen na GitHub Pages; radi u pregledniku na mobitelu kao PWA.
- Veličina (14. 12. 2026.): oko 13.800 linija koda — `index.html` ~12.000, posrednik (`proxy/jarvis-posrednik.js`) ~865, Jarvis PC (`pc/jarvis-pc.js`) ~715, plus `shop.html`, `rollback.html`, `sw.js`. Testova ~5.450 linija, 1071 provjera (jsdom, `node tests/run-all.js`).
- AI modeli: Claude (zadano Opus 5.5 od v15.7), Gemini, OpenAI (Responses API), OpenRouter; ključevi i izbor modela su po uređaju.
- Posrednik je Cloudflare Worker (verzija 18): Tuya proxy, raspored (KV + Cron svake minute), Haier hOn klima, računala (Jarvis PC), zajednički popis za kupovinu, izmjena koda preko GitHuba, pravila po vanjskoj temperaturi (Open-Meteo), Web Push obavijesti.
- Oblak: vlastita Firebase baza s prijavom (podaci po korisniku, sinkronizacija uređaja).

## Pravila za razvoj (iz `.github/jarvis-upute.md`)

- Mijenjati samo `index.html` i testove `tests/*.test.js|mjs` (kad se radi preko Jarvisove naredbe "promijeni svoj kod"); najmanja izmjena; ne čitati cijeli `index.html` (koristiti pretragu).
- Za novu mogućnost dodati test; svi testovi moraju proći ("0 palo").
- Bez ključeva, lozinki i osobnih podataka u kodu; potvrde "da/ne" i lozinka za brisanje ostaju; Jarvis ne šalje poruke ni ne zove bez potvrde.
- Tekst za korisnika na hrvatskom; sažetak izmjene u `.jarvis-izmjena.md`.
- Kod izravnog spremanja na `main` (izvan GitHub obrasca) verzija (`JARVIS_VERSION` i "Verzija X" u testovima) podiže se ručno. Od 14. 12. 2026. bez posebne kopije u `backups/` (prethodne verzije su u povijesti GitHuba).
- Korisnik je 14. 12. 2026. dao trajno dopuštenje: kad svi testovi prođu, nova verzija se sprema na GitHub (`main`) bez traženja potvrde.
- Nakon izmjene skripte u `index.html`, `shop.html`, `ekran.html` ili `rollback.html` obavezno `node tools/csp.js`; bez osvježenog otiska preglednik ne pokreće stranicu. Bez `onclick` i sličnih atributa.
- Promjena posrednika (`proxy/`) zahtijeva da korisnik ručno zalijepi novi kod na Cloudflare; u kopiji za Cloudflare `ALLOWED_ORIGINS` mora sadržavati adresu Jarvisove stranice.
- Dnevnik razgovora s Claudeom: `docs/dnevnik-razgovora.md` (javno, bez lozinki i ključeva).

## Povijest

### Početak (svibanj – rujan 2026.)
- 5. 5. – 27. 9.: datoteke učitavane ručno ("Add files via upload"), bez opisa izmjena.

### Verzija 8 (listopad 2026.)
- **8.4** (6. 10.) — prvi backup i prvi automatski testovi (113 provjera).
- **8.5** — bilježnica ideja ("Jarvis, nova ideja: …"), "Jarvis," ispred naredbi, broj verzije u postavkama.
- **8.6** — teme boja, postavke glasom, Jarvis ne glumi promjene koje ne može napraviti.
- **8.7** — popis za kupovinu, garancije, važni datumi, "Podijeli s Jarvisom" (PWA).
- **8.8** — uključivanje/isključivanje AI modela (ključevi ostaju), OpenAI preko Responses API.
- **8.9** — uklonjen Groq; WhatsApp s međunarodnim brojem, izravno i automatsko otvaranje.

### Verzija 9 (listopad – studeni 2026.)
- **9.0** (19. 10.) — rute: polazak s GPS-a ili izgovoreni, usputna stajališta, kartica rute i navigacija u Google Kartama; kartica ideja.
- **9.1** — slika iz galerije (tipka 🖼): opis, čitanje dokumenta, garancija, očitanje brojila.
- **9.2** (9. 11.) — obračunska i kontrolna očitanja, izračun HEP Kućanstvo Plavi identičan aplikaciji za režije.

### Verzija 10 (studeni – prosinac 2026.)
- **10.0** (16. 11.) — Oblak: prijava e-mailom, privatna Firebase baza, sinkronizacija uređaja.
- **10.1** — puna povijest režija, potrošnja i trošak između dva datuma.
- **10.2** — ruta od trenutne lokacije, "gdje sam", izvoz razgovora, slika kontaktu.
- **10.3** — izbor AI modela vrijedi samo za uređaj (ne sinkronizira se).
- **10.4** — prazne postavke s drugog uređaja ne brišu prave; automatski popravak.
- **10.5 – 10.6** — stanja brojila i kontrolna očitanja kao u (novoj) aplikaciji za režije.
- **10.7 – 10.8** (20. 11.) — načini rada (sarkastični butler, detektiv, dvorski engleski) i kviz protiv Jarvisa, na ekranu i dodirom.
- **10.9** (4. 12.) — upit tekstom uz glas (tihi odgovor).

### Verzija 11 — pametna kuća (7. 12. 2026.)
- **11.0** — Smart Life / Tuya prekidači glasom, tekstom, karticom i AI alatima.
- **11.1 – 11.2** — naredbe s vremenom: odbrojavanje, Tuya cloud timer, rezervni timeri.

### Verzija 12 — posrednik i klima (8. 12. 2026.)
- **12.0** — posrednik v2 na Cloudflareu: raspored radi i kad je Jarvis zatvoren; Haier hOn klima.
- **12.1** — posrednik v3: štednja upisa u besplatni KV; Test veze pokazuje rad Crona.

### Verzija 13 — računala i "spas od punice" (8. – 9. 12. 2026.)
- **13.0** — program Jarvis PC (Windows 7/10/11) preko posrednika v4: stanje, gašenje, zvuk, glazba, programi, datoteke u oba smjera, slika ekrana, daljinski pristup.
- **13.1** — Jarvis PC 2 za Windows 11 (prave mape, OneDrive, oštriji ekran, daljinski pristup kroz aplikacije).
- **13.2** — slanje slika na računalo glasom, više odjednom.
- **13.3** — poruke, popisi i podsjetnici koji spominju klimu ili računalo više nisu naredbe uređajima.
- **13.4** — brisanje ideja po broju i rezultata kviza (uz lozinku); posrednik v5 (datoteke čekaju 24 h).
- **13.5 – 13.9** — protokol "spas od punice": tiho aktiviranje, lažni dolazni poziv, zvono i uz ugašen ekran, vlastiti razlozi u postavkama.

### Verzija 14 (9. – 10. 12. 2026.)
- **14.0** — vlastite naredbe ("kad kažem X, …") i izmjena vlastitog koda preko GitHuba ("promijeni svoj kod: …" → GitHub workflow, testovi, pull request, odobrenje lozinkom, `rollback.html`); posrednik v6.
- **14.1** — video na računalu: datoteke, YouTube, poveznica s mobitela (Jarvis PC 3).
- **14.2** — "koliko linija koda imaš", glasnoća u postocima (Jarvis PC 4), izbor playera.
- **14.3** — videi zadano u MPC-HC-u.
- **14.4** — daljinski za film, međuspremnik računala, račun s fotografije, zajednički popis za kupovinu (`shop.html`, posrednik v7), potrošnja Tuya uređaja u eurima (Jarvis PC 5).

### Verzija 15 (11. – 14. 12. 2026.)
- **15.0** — buđenje računala (Wake-on-LAN, Jarvis PC 6), vrijeme i "dobro jutro" bez AI-ja, pravila po vanjskoj temperaturi, obavijesti na mobitel (Web Push, posrednik v8), tjedni izvještaj nedjeljom u 18 h.
- **15.1** — predmemorija (prompt caching) za Claude; modeli Haiku 5.5, Sonnet 5.5, Fable 5.2.
- **15.2** — tablica "Što koliko troši" (procjena i stvarno mjerenje po funkciji).
- **15.3** — jednokratna pitanja modelu (prijevod, kviz) bez popisa ~60 alata.
- **15.4** — štednja API kredita i glasa: sitnice bez AI-ja, kraći kontekst, Haiku za prijevod i kviz, pamćenje ElevenLabs fraza.
- **15.5** — "promijeni svoj kod" radi i izgovoreno, bez dvotočke.
- **15.6** — pravila po temperaturi i preko AI-ja (alat `temperature_rule`) i preko noći (posrednik v9, npr. 22:00–07:00).
- **15.7** (14. 12.) — zadani AI model Claude Opus 5.5 za sve upite: automatski odabir modela po zadanom isključen (spremljena postavka na uređaju ostaje); backup v15.6.
- **15.8** (14. 12.) — vanjska temperatura s klime (senzor vanjske jedinice, hOn `tempOutdoor`): "kolika je vanjska temperatura na klimi", "koliko je vani prema klimi", u "stanje klime", na kartici i u alatu `climate_status`. Posrednik v10.
- **15.9** (14. 12.) — pravila po vanjskoj temperaturi čitaju temperaturu s vanjske jedinice klime; prognoza (Open-Meteo) samo ako klima ne javlja. Zapis i obavijest navode izvor (klima/prognoza). Posrednik v11. Napomena: "promijeni svoj kod" iz Jarvisa javio je GitHub 403 — token na Cloudflareu (GITHUB_TOKEN) nema potrebna dopuštenja.
- **15.10** (15. 12.) — sigurnost: kartica s poveznicom prima samo obične web-adrese, prikaz mijenja i navodnike, sadržaj s weba i podijeljeni sadržaj označeni su modelu kao nepouzdani, a nakon njih radnje na uređajima i pamćenju čekaju "potvrdi". Test `tests/security.test.js`.
- **15.11** (15. 12.) — Jarvis PC 7: sam otvara samo bezopasne vrste datoteka (slike, video, glazba, PDF, tekst, dokumenti), nikad programe, skripte, prečace ni arhive; poslane datoteke dobivaju oznaku "s interneta". Jarvis javlja računala koja još imaju stariji Jarvis PC. Napomena: `jarvis-pc.exe` se gradi izvan repozitorija i mora se ručno zamijeniti na računalima.
- **15.12** (18. 12.) — nakon "upali/ugasi klimu" Jarvis kaže samo "Klima je upaljena/ugašena", bez imena klime; ime izgovara samo kad su dvije ili više klima.
- **15.13** (18. 12.) — popis za kupovinu po dućanima (košarice): "stavi u košaricu za Pevec čavle i ljepilo", "što imam u košarici za Pevec", "makni … iz košarice za …", "isprazni košaricu za …"; kartica i poslani popis složeni po dućanima; alat `shopping_list` ima polje `store`. Stavka nosi polje `store`; zajednički popis (`shop.html`, posrednik) dućane još ne prikazuje. Test `tests/shop-stores.test.js`.
- **15.14** (21. 12.) — dvije lozinke. Jednostavna (1234, na uređaju): popis za kupovinu, podsjetnici, troškovi, pravila, raspored i slična sitna brisanja. Jaka (tajna `JARVIS_PASSWORD` na Cloudflareu, posrednik v12, pauza 15 min nakon 5 pogrešnih pokušaja, ne sprema se na uređaju): odobrenje i vraćanje izmjene koda, dodavanje i uklanjanje računala (to provjerava i sam posrednik), te brisanje svega, backup, cijelo pamćenje, kontakti, garancije, ideje i vlastite naredbe. Dok tajna nije postavljena, vrijedi jednostavna. Testovi `tests/strong-password.test.js`, `posrednik-code.test.mjs`.
- **15.15** (21. 12.) — Google: uz kalendar i Gmail (samo čitanje, `gmail.readonly`) i Google zadaci. Naredbe bez AI-ja: "imam li nove pošte", "pročitaj poštu", "koji su mi zadaci", "dodaj zadatak: …"; alati `get_emails`, `read_email`, `google_tasks`. Pregled dana ("dobro jutro") uključuje kalendar, nepročitanu poštu i zadatke za danas dok je Google povezan. Kad veza istekne (oko sat vremena, ključ se ne sprema), Jarvis pokaže gumb "Poveži Google". Pošta je označena kao nepouzdan sadržaj (zaštita "potvrdi"). U Google Cloud projektu trebaju biti uključeni Gmail API i Google Tasks API. Test `tests/google.test.js`. Plan (ideje iz OpenJarvisa): još dubinsko istraživanje i nadzor po rasporedu.
- **15.16** (21. 12.) — AI agent u pozadini (posrednik v13): trajni zadaci koje posrednik provjerava po rasporedu modelom Claude Haiku 5.5, i kad je Jarvis zatvoren. Tajne na Cloudflareu: `ANTHROPIC_API_KEY`, za web `TAVILY_API_KEY`. Agent smije čitati web i stanje kuće, javiti na mobitel i upravljati samo uređajima navedenim u zadatku. Ograničenja u kodu posrednika: 20 provjera dnevno ukupno, zadatak najčešće jednom na sat, najviše 10 zadataka, 2 paljenja/gašenja i 1 obavijest po provjeri, bez upravljanja u provjeri koja je čitala web; o svakom upravljanju stiže obavijest. Novi zadatak traži "da" i jaku lozinku; brisanje jednostavnu. Naredbe: "neka agent …", "pokaži agente"; alat `background_agent`. Testovi `tests/agent.test.js`, `tests/posrednik-ai.test.mjs`. Još nije isprobano na pravom Cloudflareu. Preostalo iz plana: dubinsko istraživanje.
- **15.17** (21. 12.) — agent s rokom trajanja (posrednik v14): "neka agent do 19:30 …", "u 19:30 obriši agenta", "agent neka radi do sutra u 8". Nakon roka posrednik sam obriše zadatak, zapiše to u dnevnik agenta i pošalje obavijest. Rok postojećem zadatku traži "potvrdi" i može se samo skratiti; dulji rok znači novi zadatak (jaka lozinka). Alat `background_agent`: polje `until`, radnja `set_until`; putanja `POST /jarvis/ai/until`. Povod: Jarvis je na "u 19:30 obriši agenta" ponudio samo podsjetnik.
- **15.18** (22. 12.) — upravljanje računalima je zadano isključeno (posrednik v15): kod ostaje, ali posrednik ne prima i ne predaje naredbe ni datoteke dok korisnik ne kaže "uključi upravljanje računalima (na 2 sata)" i upiše jaku lozinku. Zadano 1 sat, najviše 12 sati, zatim se samo isključi; "isključi upravljanje računalima" ne traži lozinku. Gumb i stanje u postavkama (Računala), stanje u Test veze, obavijest pri uključivanju. Putanja `/jarvis/pc/access`, KV `pc_access`. Trajno rješenje (zaseban ključ po uređaju) odgođeno. Test `tests/pc-access.test.js`.
- **15.19** (22. 12.) — sigurnosni popravci (posrednik v16). Mapa `backups/` obrisana (sve verzije su u povijesti GitHuba). Tuđi sadržaj: i kalendar, dokumenti, fotografije i rezultati agenta; uređaji i pamćenje čekaju "potvrdi" dok je takav sadržaj u razgovoru, a sitne radnje (zadaci, događaji, podsjetnici, popis, datumi, ideje, postavke) samo u istom odgovoru; više radnji čeka na jednoj kartici. Oznake zapisa (`data-id`) zaštićene. CSP na sve tri stranice: preglednik izvršava samo skriptu čiji je otisak upisan — nakon svake izmjene skripte `node tools/csp.js` (test `tests/csp.test.js`). Obavijesti: novi uređaj i uklanjanje traže jaku lozinku, popis uređaja u postavkama. Raspored: provjera zapisa, oštećen zapis se ukloni i javi. GitHub obrazac: dva odvojena posla (Claude bez prava pisanja; objava bez pokretanja koda), točne verzije alata.
- **15.20** (22. 12.) — i zahtjev za izmjenu koda ("promijeni svoj kod") traži jaku lozinku, koju provjerava posrednik (v17); prije je lozinku tražilo samo odobrenje.
- **15.21** (22. 12.) — Claude aplikacija kao klijent Jarvisa (posrednik v18): konektor `/mcp` (MCP, OAuth s PKCE) za aplikaciju Claude na korisnikovoj pretplati, bez API ključa. "Spoji Claude" (jaka lozinka) pokaže adresu i jednokratni kod; "odspoji Claude" prekida sve veze. Alati: stanje kuće, raspored (samo čitanje), popis za kupovinu s dućanima, istraživanja; bez paljenja uređaja, vrata i računala. Zajednički popis na posredniku sada pamti i dućan. Dubinsko istraživanje: "dubinski istraži …" pripremi pitanje za aplikaciju Claude, rezultat se spremi u Jarvisa (zadnjih 20), stiže obavijest; "pokaži istraživanja", "pročitaj istraživanje"; alat `deep_research`. Testovi `tests/posrednik-mcp.test.mjs`, `tests/claude-app.test.js`.
- **15.22** (22. 12.) — nakon simulacije svih područja u pravom Chromeu (116 provjera, vanjski servisi simulirani): "prebaci se na Gemini/GPT/Claude" radi bez AI-ja; kad nema interneta ili AI servis ne odgovara, jedna jasna poruka na hrvatskom umjesto niza engleskih; natpis ANTHROPIC u traci više nije odrezan.
- **15.23** (23. 12.) — kućni ekran za tablet na zidu (`ekran.html`, posrednik v19): klima (vanjska i podešena temperatura, +/−, način rada) i jedan odabrani prekidač ("Lampice"; bira se u postavkama) s dnevnim rasporedom paljenja i gašenja koji izvršava posrednik. "Spoji kućni ekran" (jaka lozinka) daje jednokratni kod; tablet dobiva vlastiti ključ (`/wall`) koji ne otvara ništa drugo; "odspoji kućni ekran" ukida ključeve i raspored. Kamera je u drugoj aplikaciji u podijeljenom zaslonu. Testovi `tests/ekran.test.js`, `tests/posrednik-ekran.test.mjs`.
- **15.24** (23. 12.) — "spoji kućni ekran", "spoji Claude" i njihovo odspajanje rade i kad mikrofon čuje "spoj"/"odspoj".
- **15.25** (23. 12.) — popravak: izbor lampica za kućni ekran bio je prazan (čitalo se krivo polje spremljenih uređaja); ako uređaji nisu učitani, pri spajanju se sami osvježe.
- **15.26** (23. 12.) — Android aplikacija "Jarvis ekran" 1.2 (`android/`): preko cijelog zaslona, lijevo 75 % kamera sa satom i datumom ispod (dodir na kameru: puni zaslon, tipka Natrag) (vlastiti RTSP klijent, H.264/H.265, adresa preko ONVIF-a), desno `ekran.html` u WebViewu. Gradi se s `android/build.sh`; adrese, lozinke i ključ za potpis nisu u repozitoriju. `ekran.html` prilagođen uskom prikazu.
- **15.27** (23. 12.) — drugi izgled kućnog ekrana "Jedna traka" (kamera preko cijelog zaslona, sat, klima i lampice u traci na dnu) i tipka dolje desno za prebacivanje; Android aplikacija 1.3 pamti odabrani izgled. Aplikacija 1.4: polje sa satom 30 % niže, kamera dobiva to mjesto.
- **15.28** (23. 12.) — kućni ekran: dio s klimom i lampicama 20 % uži i sitniji, kamera 80 % širine (Android aplikacija 1.5). Prethodni izgled čuva grana `backup/ekran-1.4`. Aplikacija 1.6: polje sa satom još 30 % niže, kamera dobiva to mjesto. Aplikacija 1.7: snimanje kamere na tablet (tipka "Snimi" i stalno snimanje u krug s podesivim prostorom, zadano 10 GB), pregled snimki; provjera `android/test.sh`.
- **15.29** (23. 12.) — kućni ekran: tipke − i + za klimu veće, okomito ovalne. Android aplikacija 1.8: pri pokretanju uvijek povuče najnoviju stranicu. Aplikacija 1.9: označena za Android 14 (targetSdk 34), jer je Play Protect blokirao instalaciju 1.8. Aplikacija 2.0: snimanje samo na pokret (aplikacija sama prepoznaje pokret na slici; 10 s prije i 20 s nakon; osjetljivost i područje), popis "Pokret".
- **15.30** (24. 12.) — kućni ekran: tipke − i + za klimu najveće moguće (temperatura iznad, tipke dijele cijelu širinu i visinu polja).
- **15.31** (26. 12.) — kamera: izgovoreno pitanje ("što je ovo", "što ovdje piše") otvara kameru koja sama uslika nakon 3 sekunde; tipka "Prevedi" i naredba "prevedi ovaj jelovnik" prevode tekst sa slike; naredbe za kameru rade i s našim slovima ("Što vidiš?"). Kućni ekran: glasovne naredbe na tabletu ("Jarvis, upali lampice", "Jarvis, klima na 23", toplije/hladnije, grijanje/hlađenje) — Android aplikacija 2.2 sluša uslugom za govor na tabletu, stranica razumije i izvršava; tipka "Glas". Aplikacija 2.2 sadrži i popravak veze s kamerom iz 2.1 (`android/test/TestVeze.java`). Test `tests/camera-ask.test.js`.
- **15.32** (26. 12.) — kućni ekran više ne traži kod nakon nadogradnje aplikacije: spajanje se čuva i u samoj aplikaciji (Android 2.3) i vraća se ako stranica ostane bez memorije; "ekran više nije spojen" briše ključ tek kad posrednik to potvrdi dvaput u razmaku od minute. Aplikacija 2.4: dok Glas sluša, zvukovi tableta su utišani (usluga za govor je pištala pri svakom slušanju).
- **15.33** (26. 12.) — kućni ekran: jasna oznaka stanja lampica i klime (upaljeno zeleno, ugašeno crveno: natpis, rub polja, prekidač i tipke); glas prihvaća i krivo čuto ime ("Garvis", "servis") kad iza njega slijedi cijela naredba.
- **15.34** (26. 12.) — kućni ekran: vremenska prognoza na glas. "Jarvis, vremenska prognoza" prikaže prognozu preko cijelog zaslona (sada, sljedeća 24 sata, šest dana; Open-Meteo), "Jarvis, kamera" ili "Jarvis, vrati se na kameru" vraća uobičajeni prikaz. Mjesto prognoze daje se pri izradi aplikacije (Android 2.5), nije u repozitoriju.

## Kako se klima upravlja (sažetak)

Haier klima preko oblaka hOn. Jarvis (preglednik) → potpisani zahtjev posredniku na Cloudflareu (tajne `HON_EMAIL`, `HON_PASSWORD`) → hOn API → klima. Uobičajene naredbe ("upali klimu na 22", "stanje klime") prepoznaju se lokalno bez AI-ja; ostalo ide AI modelu s alatima `climate_control` i `climate_status`. Raspored i pravila po vanjskoj temperaturi izvršava posrednik i kad je Jarvis zatvoren.
