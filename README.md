# Uciekające klawisze — gra kalkulator

Klawisze kalkulatora dostały nóżki, oczy i rozbiegły się po ekranie. Na górze
wyświetlacza pojawia się proste działanie (np. `7 + 5 =`), a Ty musisz **wyklikać
je w kolejności** — na końcu wciskając `=`. Klawisze cały czas biegają, odbijają
się od ścian i od siebie, więc trzeba je gonić kursorem (lub palcem).

## Jak uruchomić

Bez instalacji i bez budowania — wystarczy otworzyć `index.html` w przeglądarce:

```powershell
Start-Process .\index.html
```

Albo dodaj ten folder jako workspace w VS Code i skorzystaj z rozszerzenia Live Server.

## Podgląd w sieci (bez hostingu)

Chcesz podesłać grę komuś linkiem? `preview.ps1` uruchamia lokalny serwer statyczny
i wystawia go przez **Cloudflare Quick Tunnel** — bez konta Cloudflare i bez deployu:

```powershell
.\preview.ps1          # start + wypisanie adresu https://....trycloudflare.com
.\preview.ps1 -Open    # to samo, ale od razu otwiera przeglądarkę
.\preview.ps1 -Stop    # zatrzymuje serwer i tunel
```

Wymaga Node.js oraz [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
w PATH (albo w `Program Files`). Adres jest tymczasowy — działa tylko dopóki
uruchomione są procesy z tego skryptu, a gra nadal działa z tego komputera.
Do stałej publikacji użyj Cloudflare Pages: `npx wrangler pages deploy .`

## Zasady

- Wyświetlacz pokazuje sekwencję klawiszy do wciśnięcia. Podświetlony token to
  następny klawisz — pozostałe są przygaszone.
- **Dobry klawisz** → świeci na zielono, sekwencja idzie dalej.
- **Zły klawisz** → `-10` punktów, `-2 s` czasu i koniec serii.
- **Koniec czasu** → `-25` punktów, seria spada do zera.
- **Seria** rośnie z każdym poprawnym działaniem i daje dodatkowe punkty
  (`+15` za każdy kolejny poziom serii).
- **Rekord** zapisuje się w `localStorage`.

Klawisz `C` nie występuje w działaniach — zamiast tego straszy uciekinierów
i rozpycha je po całym ekranie (bez kary).

## Suwaki

- **Tempo** — prędkość poruszania się klawiszy (1 = lejący się miód,
  10 = rollercoaster). Zmienia też tempo animacji nóżek.
- **Chaos** — jak bardzo klawisze zmieniają kierunek, szarpią się i jak mocno
  odbijają się od ścian (1 = spokojny spacer, 10 = totalny obłęd).

Suwaki działają w trakcie gry, więc można regulować poziom trudności na żywo.

## Sterowanie

- Kliknięcie / dotknięcie klawisza — wciśnięcie.
- Ikona pauzy lub `Esc` — pauza / wznowienie.
- Ikona głośnika — włączanie / wyciszanie dźwięku.
- `Od nowa` — reset punktów i powrót do ekranu startowego.

## Pliki

| Plik        | Zawartość                                                        |
| ----------- | ---------------------------------------------------------------- |
| `index.html`| struktura: HUD, korpus kalkulatora, wyświetlacz, pole gry, suwaki |
| `styles.css`| wygląd kalkulatora, klawisze z nóżkami i oczami, animacje        |
| `game.js`   | generator działań, punktacja, fizyka klawiszy, dźwięki           |
| `preview.ps1`| podgląd w sieci przez Cloudflare Quick Tunnel (start/stop)      |

## Co łatwo zmienić

W `game.js`, na początku pliku:

- `TASK_BASE_TIME`, `TASK_TIME_PER_KEY` — ile czasu dostajesz na działanie.
- `WRONG_KEY_TIME_PENALTY` — kara czasowa za pomyłkę.
- `KEY_CHARS` — zestaw klawiszy (kolejność = układ startowy 4×4).
- Zakresy liczb w `makeTask()` — trudność działań.
- W `updatePhysics()`: `baseSpeed` i `chaos` — dokładne mapowanie suwaków.
