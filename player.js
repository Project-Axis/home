// الاستخدام: <script src="player.js"></script>
// ثم: showPlayer({ video: videoUrl, subtitle: vttOrSrtUrl, title: "اسم الفيلم", mount: element })

const castReady = new Promise((resolve) => {
  window.__onGCastApiAvailable = (ok) => {
    if (ok) {
      cast.framework.CastContext.getInstance().setOptions({
        receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
      });
    }
    resolve(ok);
  };
  const s = document.createElement("script");
  s.onerror = () => resolve(false);
  s.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
  document.head.appendChild(s);
});

// المتصفح يقبل VTT فقط، فنحوّل SRT
async function toVttBlob(url) {
  let text = await (await fetch(url)).text();
  if (!text.trimStart().startsWith("WEBVTT")) {
    text = "WEBVTT\n\n" + text.replace(/\r/g, "")
      .replace(/(\d\d:\d\d:\d\d),(\d{3})/g, "$1.$2");
  }
  return URL.createObjectURL(new Blob([text], { type: "text/vtt" }));
}

let sendCurrent = null, listening = false;

const prefs = { size: 100, bg: "#000000b3" };
try { Object.assign(prefs, JSON.parse(localStorage.getItem("cc-style"))); } catch (e) {}
const cueStyle = document.head.appendChild(document.createElement("style"));
function applyCue() {
  cueStyle.textContent = `#player video::cue{font-size:${prefs.size}%;background-color:${prefs.bg};color:#fff}`;
  try { localStorage.setItem("cc-style", JSON.stringify(prefs)); } catch (e) {}
}
applyCue();

function extras(video, type) {
  const box = document.createElement("div");
  box.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0";
  const css = "padding:10px;border-radius:10px;border:1px solid #555;background:#111;color:#fff;font:inherit;cursor:pointer";
  const btn = (text, onclick) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: text, onclick });
    b.style.cssText = css + ";flex:1";
    box.append(b);
    return b;
  };
  const url = new URL(video, location.href);
  if (/Android/i.test(navigator.userAgent)) {
    btn("فتح بتطبيق آخر", () => {
      location.href = `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.slice(0, -1)};action=android.intent.action.VIEW;type=${type};end`;
    });
  } else if (navigator.share) {
    btn("مشاركة / فتح بتطبيق", () => navigator.share({ url: url.href }).catch(() => {}));
  }
  const copy = btn("نسخ الرابط", async () => {
    try { await navigator.clipboard.writeText(url.href); copy.textContent = "انتسخ ✓"; }
    catch (e) { prompt("انسخ الرابط", url.href); }
  });
  const select = (label, key, options) => {
    const s = document.createElement("select");
    s.setAttribute("aria-label", label);
    s.style.cssText = css + ";flex:1";
    options.forEach(([name, value]) => s.add(new Option(label + ": " + name, value)));
    s.value = prefs[key];
    s.onchange = () => { prefs[key] = s.value; applyCue(); };
    box.append(s);
  };
  select("حجم الترجمة", "size", [["صغير", 75], ["عادي", 100], ["كبير", 140], ["كبير جداً", 180]]);
  select("الخلفية", "bg", [["بدون", "#00000000"], ["أسود شفاف", "#000000b3"], ["أسود", "#000000ff"], ["أزرق", "#0b3d91cc"], ["رمادي", "#555555cc"]]);
  return box;
}

async function showPlayer({ video, type = "video/mp4", subtitle, subtitleIsVtt = false, title = "", mount = document.body }) {
  mount.innerHTML = "";

  const player = document.createElement("video");
  player.src = video;
  player.controls = true;
  player.playsInline = true;
  player.setAttribute("x-webkit-airplay", "allow"); // آيفون
  player.style.cssText = "width:100%;border-radius:12px;background:#000";

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Cast to TV / العرض على التلفزيون";
  button.style.cssText = "display:block;width:100%;margin:10px 0;padding:12px;border:0;border-radius:10px;background:#fff;color:#000;font:700 14px inherit;font-family:inherit;cursor:pointer";
  const note = document.createElement("p");
  note.setAttribute("role", "status");
  button.onclick = async () => {
    note.textContent = "";
    if (!(await castReady)) {
      note.textContent = "الكاست غير متوفر بهذا المتصفح. افتح الموقع بـ Google Chrome.";
      return;
    }
    const ctx = cast.framework.CastContext.getInstance();
    try {
      if (ctx.getCurrentSession()) await sendCurrent();
      else await ctx.requestSession();
    } catch (e) {
      if (e !== "cancel") note.textContent = "ما تم الاتصال (" + e + "). تأكد الموبايل والتلفزيون على نفس الواي فاي.";
    }
  };
  mount.append(player, button, note, extras(video, type));
  player.onerror = () => {
    const msg = document.createElement("p");
    msg.textContent = "المتصفح ما كدر يشغل هاي الصيغة. جرّب جودة ثانية أو حمّل الفيلم.";
    mount.append(msg);
  };
  mount.scrollIntoView({ behavior: "smooth" });

  if (subtitle) {
    try {
      const track = document.createElement("track");
      track.kind = "subtitles";
      track.srclang = "ar";
      track.label = "العربية";
      track.default = true;
      track.src = await toVttBlob(subtitle);
      player.appendChild(track);
    } catch (e) {
      console.warn("تعذر تحميل الترجمة", e);
    }
  }

  if (!(await castReady)) return;

  const context = cast.framework.CastContext.getInstance();

  async function sendToTv() {
    const session = context.getCurrentSession();
    if (!session) return;

    const info = new chrome.cast.media.MediaInfo(video, type);
    info.metadata = new chrome.cast.media.GenericMediaMetadata();
    info.metadata.title = title;
    const request = new chrome.cast.media.LoadRequest(info);

    // التلفزيون يحتاج رابط VTT حقيقي (https + CORS)، وليس blob
    if (subtitle && (subtitleIsVtt || /\.vtt(\?|$)/i.test(subtitle))) {
      const t = new chrome.cast.media.Track(1, chrome.cast.media.TrackType.TEXT);
      t.trackContentId = new URL(subtitle, location.href).href;
      t.trackContentType = "text/vtt";
      t.subtype = chrome.cast.media.TextTrackType.SUBTITLES;
      t.language = "ar";
      info.tracks = [t];
      request.activeTrackIds = [1];
      const style = new chrome.cast.media.TextTrackStyle();
      style.fontScale = prefs.size / 100;
      style.foregroundColor = "#FFFFFFFF";
      style.backgroundColor = prefs.bg.toUpperCase();
      info.textTrackStyle = style;
    }

    request.currentTime = player.currentTime;
    player.pause();
    try {
      await session.loadMedia(request);
      note.textContent = info.tracks ? "انرسل للتلفزيون ويا الترجمة." : "انرسل بدون ترجمة (ماكو ملف VTT).";
    } catch (e) {
      note.textContent = "فشل الإرسال: " + (e && e.code || e);
    }
  }

  sendCurrent = sendToTv;
  if (!listening) {
    listening = true;
    context.addEventListener(
      cast.framework.CastContextEventType.SESSION_STATE_CHANGED,
      (e) => {
        if (e.sessionState === cast.framework.SessionState.SESSION_STARTED) sendCurrent();
      }
    );
  }
  sendToTv(); // إذا كان متصلاً من قبل
}
