-- Uygulama simgesi. Yeniden üretmek için: npm run icon
local s = app.new(32, 32)
local layer = s.layer
local dark, face, edge, shade = "#14141f", "#2b2b45", "#45456b", "#1f1f33"

-- Köşeleri basamaklı kare
local function body(x, y, inset)
  local low, high = 3 + inset, 28 - inset
  if x < low or x > high or y < low or y > high then return false end
  local dx, dy = math.min(x - low, high - x), math.min(y - low, high - y)
  return dx + dy >= 4 and not (dx == 0 and dy < 4) and not (dy == 0 and dx < 4)
end
for y = 0, 31 do
  for x = 0, 31 do
    if body(x, y, 1) then
      layer:set(x, y, y > 25 and shade or y < 6 and edge or (x // 4 + y // 4) % 2 == 0 and face or "#30304d")
    elseif body(x, y, 0) then
      layer:set(x, y, dark)
    end
  end
end

-- Çizilen pikseller: soldan sağa ısınan renkler
for i, c in ipairs { "#7b4fd6", "#b04fd6", "#e0508c", "#f06a4f", "#f7a04a" } do
  local x, y = 6 + (i - 1) * 2, ({ 21, 23, 23, 21, 21 })[i]
  for dx = 0, 1 do for dy = 0, 1 do layer:set(x + dx, y + dy, c) end end
end

-- Kalem: sol alttan sağ üste
local function dot(x, y, c) layer:set(x, y, c) end
dot(15, 20, "#14141f") dot(15, 19, "#f3d6a8") dot(16, 20, "#d9a86c") dot(16, 19, "#f3d6a8")
for i = 0, 6 do
  local x, y = 16 + i, 18 - i
  dot(x, y, "#ffe07a") dot(x + 1, y, "#f7b83d") dot(x + 1, y + 1, "#d98a2b") dot(x + 2, y + 1, i < 6 and "#b56a1f" or "#d98a2b")
end
dot(23, 11, "#c9d3e6") dot(24, 11, "#9aa7c2") dot(24, 12, "#7683a3") dot(25, 12, "#7683a3")
for _, p in ipairs { { 24, 10 }, { 25, 10 }, { 25, 11 }, { 26, 11 } } do dot(p[1], p[2], p[1] + p[2] > 35 and "#d9446a" or "#ff7d99") end

s:save("build/icon.png", { scale = 32 })
