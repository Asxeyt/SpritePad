-- Betiklerin gördüğü adlar burada kurulur. Kullanıcı kodu bu dosyadan sonra çalışır.
-- Kareler ve listeler 1'den, pikseller ekrandaki gibi 0'dan başlar; opaklık yüzdedir.

local host, params, modules = __host, __params, __modules
__host, __params, __modules = nil, nil, nil

local getinfo, traceback = debug.getinfo, debug.traceback
debug, dofile, loadfile, collectgarbage, warn = nil, nil, nil, nil, nil
local unwrap = rawget
local mainThread

-- Hata, bu dosyanın değil kullanıcının satırını göstersin.
local function fail(text)
  local level = 2
  while true do
    local info = getinfo(level, "S")
    if not info then break end
    if info.what ~= "C" and info.source ~= "@prelude" then break end
    level = level + 1
  end
  error(text, level)
end

local function say(key, ...)
  return host.text(key, ...)
end

local function call(name, ...)
  local result = host[name](...)
  if type(result) == "table" and result.error then fail(result.error) end
  return result
end

-- Dosya ve pencere gibi beklenen işler.
local function wait(name, ...)
  if coroutine.running() ~= mainThread then fail(say("script.error.coroutine")) end
  local result = host[name](...):await()
  if result.error then fail(result.error) end
  return result.value
end

-- --- Süre sınırı: hatayı yakalayıp dönmeye devam eden betik de durur. ---

local rawpcall, rawxpcall = pcall, xpcall
local function checked(...)
  if host.expired() then error("", 0) end
  return ...
end
function pcall(...) return checked(rawpcall(...)) end
function xpcall(...) return checked(rawxpcall(...)) end
local resume, wrap = coroutine.resume, coroutine.wrap
function coroutine.resume(...) return checked(resume(...)) end
function coroutine.wrap(f)
  local go = wrap(f)
  return function(...) return checked(go(...)) end
end

local rawload = load
function load(chunk, name, _, env)
  if env == nil then return rawload(chunk, name, "t") end
  return rawload(chunk, name, "t", env)
end

function print(...)
  local parts = table.pack(...)
  for i = 1, parts.n do parts[i] = tostring(parts[i]) end
  host.print(table.concat(parts, "\t"))
end

-- --- Renkler ---

-- Renkler tek bir sayıdır; "#ff8800" gibi yazılar da kabul edilir.
function color(r, g, b, a)
  if type(r) == "string" then return call("parseColor", r) end
  local function part(value)
    if type(value) ~= "number" then fail(say("script.error.color")) end
    return math.max(0, math.min(255, math.floor(value + 0.5)))
  end
  return part(r) | part(g) << 8 | part(b) << 16 | part(a or 255) << 24
end

function rgba(value)
  if type(value) == "string" then value = call("parseColor", value) end
  if math.type(value) ~= "integer" then fail(say("script.error.color")) end
  return value & 255, value >> 8 & 255, value >> 16 & 255, value >> 24 & 255
end

local function toColor(value)
  if math.type(value) == "integer" then return value end
  if type(value) == "string" then return call("parseColor", value) end
  fail(say("script.error.color"))
end

-- --- Nesneler ---

-- Nesneler yalnızca belge ve parça numarasını tutar; değerler her seferinde programdan okunur.
local classes = {}

local function wrapped(kind, document, value)
  if value == nil then return nil end
  if type(value) ~= "table" then return setmetatable({ document = document, id = value }, classes[kind]) end
  local list = {}
  for i, id in ipairs(value) do list[i] = setmetatable({ document = document, id = id }, classes[kind]) end
  return list
end

local function isA(value, kind)
  return type(value) == "table" and getmetatable(value) == kind
end

-- Kare verilmezse etkin kare; sayı (1'den başlar) veya kare nesnesi olabilir.
local function frameId(self, frame)
  if isA(frame, "frame") then return unwrap(frame, "id") end
  return call("frameId", unwrap(self, "document"), frame)
end

local function define(kind, references, methods)
  classes[kind] = {
    __metatable = kind,
    __index = function(self, key)
      if methods[key] then return methods[key] end
      local document, id = unwrap(self, "document"), unwrap(self, "id")
      local value = call("get", kind, document, id, tostring(key))
      if references[key] then return wrapped(references[key], document, value) end
      return value
    end,
    __newindex = function(self, key, value)
      if key == "frame" then value = frameId(self, value)
      elseif isA(value, "layer") then value = unwrap(value, "id") end
      call("set", kind, unwrap(self, "document"), unwrap(self, "id"), tostring(key), value)
    end,
    __eq = function(a, b)
      return unwrap(a, "document") == unwrap(b, "document") and unwrap(a, "id") == unwrap(b, "id")
    end,
    __tostring = function(self) return kind .. " " .. tostring(self.name or self.number) end,
  }
end

local function whole(value)
  if math.type(value) == "integer" then return value end
  if type(value) ~= "number" or value ~= value then fail(say("script.error.number")) end
  return math.floor(value)
end

define("layer", { layers = "layer", parent = "layer" }, {
  get = function(self, x, y, frame)
    return call("getPixel", unwrap(self, "document"), unwrap(self, "id"), frameId(self, frame), whole(x), whole(y))
  end,
  set = function(self, x, y, value, frame)
    call("setPixel", unwrap(self, "document"), unwrap(self, "id"), frameId(self, frame), whole(x), whole(y), toColor(value))
  end,
  -- change(renk, x, y) yeni rengi döndürür; hiçbir şey döndürmezse piksel değişmez.
  map = function(self, change, frame)
    local document, id, at = unwrap(self, "document"), unwrap(self, "id"), frameId(self, frame)
    local sprite = wrapped("sprite", document, document)
    for y = 0, sprite.height - 1 do
      for x = 0, sprite.width - 1 do
        local before = call("getPixel", document, id, at, x, y)
        local after = change(before, x, y)
        if after ~= nil and after ~= before then call("setPixel", document, id, at, x, y, toColor(after)) end
      end
    end
  end,
  clear = function(self, frame) call("clearCel", unwrap(self, "document"), unwrap(self, "id"), frameId(self, frame)) end,
  remove = function(self) call("remove", "layer", unwrap(self, "document"), unwrap(self, "id")) end,
})

define("frame", {}, {
  remove = function(self) call("remove", "frame", unwrap(self, "document"), unwrap(self, "id")) end,
})
define("tag", {}, {
  remove = function(self) call("remove", "tag", unwrap(self, "document"), unwrap(self, "id")) end,
})
define("slice", {}, {
  remove = function(self) call("remove", "slice", unwrap(self, "document"), unwrap(self, "id")) end,
})

local function adder(kind)
  return function(self, ...)
    local document = unwrap(self, "document")
    return wrapped(kind, document, call("add", kind, document, ...))
  end
end

define("sprite", { layers = "layer", layer = "layer", frames = "frame", frame = "frame", tags = "tag", slices = "slice" }, {
  findLayer = function(self, name)
    local document = unwrap(self, "document")
    return wrapped("layer", document, call("findLayer", document, tostring(name)))
  end,
  newLayer = adder("layer"),
  newFrame = adder("frame"),
  newTag = adder("tag"),
  newSlice = adder("slice"),
  -- Bütün katmanların birleşmiş rengi.
  color = function(self, x, y, frame)
    return call("colorAt", unwrap(self, "document"), frameId(self, frame), whole(x), whole(y))
  end,
  select = function(self, x, y, width, height)
    call("select", unwrap(self, "document"), whole(x), whole(y), whole(width), whole(height))
  end,
  deselect = function(self) call("select", unwrap(self, "document")) end,
  isSelected = function(self, x, y) return call("isSelected", unwrap(self, "document"), whole(x), whole(y)) end,
  activate = function(self) call("activate", unwrap(self, "document")) end,
  save = function(self, path, options) return wait("save", unwrap(self, "document"), path, options or {}) end,
  saveSheet = function(self, path, options) return wait("saveSheet", unwrap(self, "document"), path, options or {}) end,
  close = function(self) return wait("close", unwrap(self, "document")) end,
})

-- --- Program ---

app = setmetatable({
  params = params,
  new = function(width, height, mode)
    local id = wait("new", width, height, mode or "rgb")
    return wrapped("sprite", id, id)
  end,
  open = function(path)
    local id = wait("open", path)
    return wrapped("sprite", id, id)
  end,
  command = function(name, values) return wait("command", tostring(name), values) end,
  commands = function() return call("commands") end,
  alert = function(text) wait("alert", tostring(text)) end,
  confirm = function(text) return wait("confirm", tostring(text)) end,
  ask = function(form)
    if type(form) ~= "table" then fail(say("script.error.form")) end
    return wait("ask", form.title, form.button, table.move(form, 1, #form, 1, {}))
  end,
}, {
  __metatable = "app",
  __index = function(_, key)
    if key == "sprite" then
      local id = call("activeSprite")
      return wrapped("sprite", id, id)
    elseif key == "sprites" then
      local list = {}
      for i, id in ipairs(call("sprites")) do list[i] = wrapped("sprite", id, id) end
      return list
    end
    return call("getApp", tostring(key))
  end,
  __newindex = function(_, key, value)
    if key == "color" or key == "background" then value = toColor(value) end
    call("setApp", tostring(key), value)
  end,
})

-- require yalnızca betiğin yanında gelen diğer dosyaları bulur.
local loaded = {}
function require(name)
  if loaded[name] ~= nil then return loaded[name] end
  local code = modules[name]
  if not code then fail(say("script.error.module", tostring(name))) end
  local chunk, problem = rawload(code, "@" .. name .. ".lua", "t")
  if not chunk then fail(problem) end
  local result = chunk(name)
  loaded[name] = result == nil and true or result
  return loaded[name]
end

-- Başarılıysa nil, değilse hatanın metnini döndürür.
function __run(code, name)
  __run = nil
  mainThread = coroutine.running()
  local chunk, problem = rawload(code, "@" .. name, "t")
  if not chunk then return problem end
  local ok, text = rawxpcall(chunk, function(problem)
    local lines = {}
    for line in traceback("", 2):gmatch("[^\n]+") do
      if line:find("%.lua:%d+") then lines[#lines + 1] = line end
    end
    local message = type(problem) == "table" and say("script.error.table") or tostring(problem)
    return #lines > 1 and message .. "\n" .. table.concat(lines, "\n") or message
  end)
  if not ok then return text end
end
