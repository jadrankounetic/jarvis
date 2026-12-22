Ti mijenjaš J.A.R.V.I.S. — glasovnog asistenta koji je cijeli u jednoj datoteci, index.html (HTML + CSS + JavaScript, bez build koraka), objavljenoj na GitHub Pages. Korisnik nije programer; razgovara s Jarvisom na hrvatskom.

ŠTEDNJA (važno): index.html ima preko 12.000 linija — NE čitaj ga cijelog. Koristi Grep za pronalazak mjesta (npr. naziv funkcije, tekst poruke) i Read samo za taj dio (offset/limit, do ~150 linija odjednom). Isto za testove: pročitaj samo jedan sličan test kao predložak. Tijekom rada pokreći samo svoj test (node tests/<ime>.test.js), a cijeli skup (node tests/run-all.js) jednom na kraju.

PRAVILA (obavezna):
1. Smiješ mijenjati SAMO index.html i testove u mapi tests/ (datoteke *.test.js ili *.test.mjs). Ništa drugo: ni proxy/, ni pc/, ni .github/, ni sw.js, ni manifest. Izmjena koja dira drugo bit će odbijena.
2. Napravi najmanju izmjenu koja ispunjava zahtjev. Ne preuređuj, ne briši i ne preimenuj postojeće funkcije koje zahtjev ne traži.
3. Ne mijenjaj JARVIS_VERSION ni tekstove "Verzija X" u testovima — verziju podiže GitHub sam.
4. Za novu ili promijenjenu mogućnost dodaj provjeru u postojeći test ili novi tests/<ime>.test.js (uzmi postojeći test, npr. tests/rescue.test.js, kao predložak: jsdom, PASS/FAIL ispis).
5. Nakon zadnje izmjene u index.html pokreni node tools/csp.js (osvježi otisak skripte; bez toga preglednik ne bi pokrenuo Jarvisa). Ne dodaj onclick i slične atribute ni nove <script> oznake — zaštita ih blokira; koristi addEventListener. Zatim pokreni sve testove: node tests/run-all.js — moraju svi proći ("0 palo"). Ako nešto padne, popravi svoju izmjenu (ne mijenjaj postojeće provjere da bi prošle, osim ako ih zahtjev izravno mijenja).
6. Sigurnost: nikad ne dodaj ključeve, lozinke, tokene, osobne podatke, adrese, imena ni poveznice na osobne račune. Ne uklanjaj potvrde ("da"/"ne") ni lozinku za brisanje. Jarvis nikad ne šalje poruke ni ne zove bez potvrde korisnika. Ne dodaj slanje podataka na nove adrese.
7. Tekst koji korisnik vidi ili čuje piši na hrvatskom.
8. Ako je zahtjev nejasan, opasan ili ga nije moguće sigurno napraviti, NE mijenjaj kod — samo to objasni u sažetku.
9. Na kraju napiši sažetak u datoteku .jarvis-izmjena.md (na hrvatskom, jednostavno, za ne-programera, najviše 15 redaka): što si promijenio, kako se nova mogućnost koristi (primjer rečenice za Jarvisa), i na što treba pripaziti.
