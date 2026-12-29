import type { Language } from '../i18n'

const tr = `SpritePad komut satırı

  spritepad <dosyalar…> [işlemler] [çıktılar]

Dosyalar: çizimler, klasörler veya "resimler/*.png" gibi kalıplar.

İşlemler (yazdığın sırayla her dosyaya uygulanır)
  --script <dosya.lua>      Lua betiği çalıştırır
  --param <ad=değer>        Betiğe app.params.ad olarak geçer
  --command "<ad> <k=d>…"   Bir komut çalıştırır; örneğin "edit.outline color=#000000"
  --trim                    Boş kenarları kırpar
  --crop <x,y,en,boy>       Tuvali bu alana getirir
  --resize <en>x<boy>       Çizimi yeniden boyutlandırır
  --color-mode <kip>        rgb, indexed veya grayscale
  --palette <dosya>         Paleti dosyadakiyle değiştirir
  --layer <ad>              Yalnızca bu katmanlar (birden çok yazılabilir)
  --hide-layer <ad>         Bu katman olmadan
  --frames <2-5>            Yalnızca bu kareler
  --tag <ad>                Yalnızca bu etiketteki kareler

Çıktılar ({name}: dosyanın adı, {tag}: her etiket ayrı, {layer}: her katman ayrı)
  --save <yol>              Biçim uzantıdan anlaşılır: png gif jpg bmp tga pcx flc aseprite
                            Birden çok kare png gibi bir biçime yazılırsa adların sonuna sayı eklenir
  --sheet <yol.png>         Sprite sheet ve JSON; {name} yoksa bütün dosyalar tek atlasta
  --slices <yol.png>        Her slice ayrı dosyaya
  --info                    Çizim bilgilerini JSON olarak yazar

Çıktı seçenekleri
  --scale <1-32>            Büyütme
  --quality <1-100>         JPG kalitesi
  --background <#renk>      JPG, PCX ve FLC'de boş yerlerin rengi
  --no-loop                 GIF bir kez oynar
  --layout <dizilim>        packed, rows, columns, horizontal veya vertical
  --per-line <n>            Sıradaki kare sayısı
  --split <neye göre>       none, layers veya slices
  --data <veri>             json, json-list veya none
  --pattern <ad>            Karelerin adı; örneğin {name}-{tag}-{frame}
  --gap <n> --border <n>    Boşluklar
  --sheet-trim --extrude --power-of-two --skip-empty --no-merge

Diğer
  --timeout <saniye>        Betiğin en uzun çalışma süresi (300)
  --lang <tr|en>  --version  --help

Örnekler
  spritepad *.aseprite --save "png/{name}.png" --scale 4
  spritepad kahraman.aseprite --save "{name}-{tag}.gif"
  spritepad karakterler --sheet atlas.png --sheet-trim --gap 1
  spritepad *.png --script golge.lua --param renk=#222034 --save "yeni/{name}.png"
`

const en = `SpritePad command line

  spritepad <files…> [actions] [outputs]

Files: sprites, folders or patterns such as "images/*.png".

Actions (applied to every file, in the order you write them)
  --script <file.lua>       Runs a Lua script
  --param <name=value>      Available to the script as app.params.name
  --command "<id> <k=v>…"   Runs a command, for example "edit.outline color=#000000"
  --trim                    Removes empty edges
  --crop <x,y,w,h>          Changes the canvas to this area
  --resize <w>x<h>          Scales the sprite
  --color-mode <mode>       rgb, indexed or grayscale
  --palette <file>          Replaces the palette with the one in the file
  --layer <name>            Only these layers (can be repeated)
  --hide-layer <name>       Without this layer
  --frames <2-5>            Only these frames
  --tag <name>              Only the frames in this tag

Outputs ({name}: file name, {tag}: one per tag, {layer}: one per layer)
  --save <path>             Format comes from the extension: png gif jpg bmp tga pcx flc aseprite
                            Several frames in a format such as png get numbered names
  --sheet <path.png>        Sprite sheet and JSON; without {name} all files share one atlas
  --slices <path.png>       Every slice in its own file
  --info                    Prints information about the sprites as JSON

Output options
  --scale <1-32>            Enlargement
  --quality <1-100>         JPG quality
  --background <#color>     Colour for empty areas in JPG, PCX and FLC
  --no-loop                 GIF plays once
  --layout <layout>         packed, rows, columns, horizontal or vertical
  --per-line <n>            Frames per line
  --split <by>              none, layers or slices
  --data <data>             json, json-list or none
  --pattern <name>          Frame names, for example {name}-{tag}-{frame}
  --gap <n> --border <n>    Spacing
  --sheet-trim --extrude --power-of-two --skip-empty --no-merge

Other
  --timeout <seconds>       Longest time a script may run (300)
  --lang <tr|en>  --version  --help

Examples
  spritepad *.aseprite --save "png/{name}.png" --scale 4
  spritepad hero.aseprite --save "{name}-{tag}.gif"
  spritepad characters --sheet atlas.png --sheet-trim --gap 1
  spritepad *.png --script shadow.lua --param color=#222034 --save "new/{name}.png"
`

export const HELP: Record<Language, string> = { tr, en }
