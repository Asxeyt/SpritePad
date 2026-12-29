# Betikler, eklentiler ve komut satırı

Aynı işi tekrar tekrar yapmamak için üç yol var:

1. **İş akışı kaydet.** Betikler → İş Akışı Kaydet, menü komutlarını kullan, aynı menüden durdur. Adını verince Betikler menüsüne eklenir.
2. **Betik yaz.** Betikler → Betik Konsolu. Dil Lua 5.4.
3. **Komut satırı.** Yüzlerce dosyayı programı açmadan dönüştürür.

Kaydettiğin iş akışı da bir Lua betiğidir; betik klasöründe açıp değiştirebilirsin. Her betiğe Ayarlar → Otomasyon bölümünden kısayol verilebilir. Bir betiğin yaptığı her şey tek geri alma adımıdır, hata olursa hiçbir şey değişmez.

## Betik yazmak

Kareler ve listeler 1'den, pikseller sol üstten ve 0'dan başlar. Opaklık yüzdedir (0–100).

```lua
-- Etkin katmandaki her rengi biraz koyulaştırır.
app.sprite.layer:map(function(c)
  local r, g, b, a = rgba(c)
  if a > 0 then return color(r * 0.8, g * 0.8, b * 0.8, a) end
end)
```

```lua
-- Kullanıcıya sorup yeni bir gölge katmanı yapar.
local form = app.ask {
  title = "Gölge", button = "Ekle",
  { id = "renk", label = "Renk", type = "color", value = "#222034" },
  { id = "uzaklik", label = "Uzaklık", value = 1, min = 1, max = 8 },
}
if not form then return end

local sprite = app.sprite
local source = sprite.layer
local shadow = sprite:newLayer("Gölge")
for y = 0, sprite.height - 1 do
  for x = 0, sprite.width - 1 do
    if source:get(x, y) ~= 0 then shadow:set(x + form.uzaklik, y + form.uzaklik, form.renk) end
  end
end
app.command("layer.moveDown")
```

### Program: `app`

| Ad | Ne yapar |
| --- | --- |
| `app.sprite`, `app.sprites` | Etkin çizim, açık çizimler |
| `app.color`, `app.background` | Ön ve arka renk (değiştirilebilir) |
| `app.new(en, boy, kip)` | Yeni çizim; kip `"rgb"`, `"indexed"` veya `"grayscale"` |
| `app.open(yol)` | Çizim açar. Programın içinde dosya penceresi çıkar, yol yalnızca komut satırında kullanılır |
| `app.command(ad, değerler)` | Menüdeki bir komutu çalıştırır. Bütün adlar: `app.commands()` |
| `app.ask { … }` | Form gösterir, değerleri tablo olarak verir; vazgeçilirse `nil`. Alan türleri `number`, `text`, `color`, `checkbox`, `choice` (`options` listesiyle) |
| `app.alert(yazı)`, `app.confirm(yazı)` | Mesaj, evet/vazgeç sorusu |
| `app.params` | Komut satırından `--param ad=değer` ile gelenler |
| `print(…)` | Konsola yazar |
| `color(r, g, b, a)`, `rgba(renk)` | Renk yapar, parçalarına ayırır. `"#ff8800"` yazısı da her yerde geçerli; 0 saydamdır |
| `require "ad"` | Betik klasöründeki veya eklentideki `ad.lua` dosyası |

### Çizim

| Ad | |
| --- | --- |
| `width`, `height`, `mode`, `name`, `path`, `isModified` | Yalnızca okunur |
| `layer`, `frame`, `palette` | Etkin katman, etkin kare, renk listesi (değiştirilebilir) |
| `layers`, `frames`, `tags`, `slices` | Listeler |
| `findLayer(ad)`, `newLayer(ad)`, `newFrame(süre)` | |
| `newTag { name, from, to, direction }`, `newSlice { name, x, y, width, height }` | |
| `color(x, y, kare)` | Bütün katmanların birleşmiş rengi |
| `select(x, y, en, boy)`, `deselect()`, `isSelected(x, y)` | |
| `save(yol, { scale, quality, allFrames, … })`, `saveSheet(yol, { layout, … })` | Biçim uzantıdan anlaşılır; programın içinde kaydetme penceresi çıkar |
| `activate()`, `close()` | |

### Katman, kare, etiket, slice

- **Katman:** `name`, `isVisible`, `isLocked`, `opacity`, `blend`, `kind`, `layers`, `parent`, `get(x, y, kare)`, `set(x, y, renk, kare)`, `map(işlev, kare)`, `clear(kare)`, `remove()`
- **Kare:** `number`, `duration` (milisaniye), `remove()`
- **Etiket:** `name`, `from`, `to`, `direction`, `remove()`
- **Slice:** `name`, `x`, `y`, `width`, `height`, `remove()`

Yanlış yazılan adlarda hata mesajı, var olan adları gösterir.

## Eklenti yapmak

Eklenti, içinde `extension.json` bulunan bir zip dosyasıdır. Betikler → Eklenti Kur… ile kurulur.

```json
{
  "name": "piksel-araclari",
  "title": "Piksel Araçları",
  "version": "1.0.0",
  "author": "Adın",
  "description": "Gölge ve renk betikleri",
  "scripts": [{ "file": "golge.lua", "title": "Gölge Ekle", "shortcut": "CmdOrCtrl+Alt+G" }],
  "palettes": ["sicak.gpl"]
}
```

`name` yalnızca küçük harf, rakam ve tire içerebilir. Önerdiğin kısayol, programın kendi kısayollarından biriyse kullanılmaz.

Betikler kum havuzunda çalışır: açık çizimleri değiştirebilir ama bilgisayardaki dosyalara, internete ve başka programlara ulaşamaz.

## Komut satırı

```sh
spritepad karakterler --sheet atlas.png --sheet-trim --gap 1
spritepad "*.aseprite" --save "png/{name}.png" --scale 4
spritepad kahraman.aseprite --save "{name}-{tag}.gif"
spritepad "*.png" --script golge.lua --param renk=#222034 --save "yeni/{name}.png"
```

Bütün seçenekler: `spritepad --help`. Çıkış kodu 0 sorunsuz, 1 bazı dosyalar yapılamadı, 2 komut yanlış yazıldı demektir. Yazılan dosyaların adları hata akışına (stderr), `--info` ve `print` çıktısı normal akışa gider.

Komut, kurulu programın içindedir:

- **Mac:** `/Applications/SpritePad.app/Contents/Resources/bin/spritepad`
- **Windows:** `%LOCALAPPDATA%\Programs\SpritePad\resources\bin\spritepad.cmd`
