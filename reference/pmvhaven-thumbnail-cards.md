# pmvhaven.com thumbnail cards: trimmed reference

Trimmed from real OuterHTML (captured Oct 2026). Long SVG paths, repeated badge markup and most Tailwind utility classes are shortened (`…`); structure, hooks and anything a userscript is likely to target are kept. `<!-- … -->` comments are my annotations. `data-v-xxxx` scoped attributes differ per page/component and are omitted except where noted. The site is a Vue/Nuxt SPA, so cards are re-rendered and reused; don't cache per-card state in the DOM.

## Cross-card notes

- Every card is an `<a href="/video/<slug>_<id>…">`. The 24-hex id after the last `_` is normally the video `_id`.
- Home, search, profile, discover, popular and trending cards also have `data-video-id="<_id>"` on the `<a>`. **On the search card the href id and `data-video-id` differ** (the href carries a legacy `oldId`; `data-video-id` is the current `_id`). Prefer `data-video-id` when present.
- The preview is always the first child element of the `<a>` and has the class `aspect-video` (and `relative`). Selector used by the watch-later script: `a[href^="/video/"] > .aspect-video`.
- The native favourite button (`button.absolute.bottom-3.left-3.z-30`, title "Add to favorites") exists only on the large grid cards (home, search, profile, discover, popular, trending), sits inside the preview div, and is shown only while the card is hovered (Vue toggles it; on the profile card it carries `style="display: none;"` when not hovered). Video-page cards have none.
- Hover is JS-driven: simulated hover (e.g. Vimium link hints) fires synthetic mouse events and does **not** trigger CSS `:hover`.
- `data-pmvbl="1"` on the `<a>` and the trailing `button.pmvbl-btn` (3-dot menu) are added by the blacklist userscript, not by the site.
- Song data is exposed on home/profile/trending/popular/discover cards as a chip button whose `title` is `Search for: <artist> - <song>` (several songs: `Search for: <a1> - <s1>, <a2> - <s2>, …`; see the home card). With many songs the chip text collapses to `N songs` while the `title` still holds the full list (see the discover card). On trending cards the song/content row can be present but empty with `style="display: none;"` (no song chip). Search and video-page cards have no song chip.
- Known endpoints (same-origin, cookie auth, no CSRF header seen):
  - `PUT /api/videos/<id>/favorite` body `{"action":"favorite"}`
  - `POST` / `DELETE /api/user/watch-later/<id>` (no body)
  - `GET /api/user/watch-later?page=1&limit=24&_t=<ts>` returns `{success, videos[{_id, oldId?, …}], pagination{page, limit, total, totalPages}}`
  - `GET` / `PUT /api/user/content-filters` (whole preferences object including `blacklistedMusic: [{artist, song}]`)

---

## 1. Home card (`?from=home`)

Large card. Has song chip, tags, quality badge. Trending/popular cards use the same markup with `?from=trending` / `?from=popular`.

```html
<a data-v-5bb01d14 href="/video/<slug>_<id>?from=home"
   class="bg-gradient-to-br from-[#1A1A1A] to-[#151515] rounded-xl overflow-hidden border border-[#2A2A2A] … cursor-pointer group hover:-translate-y-1"
   data-video-id="<_id>">

  <div class="aspect-video bg-[#0F0F0F] overflow-hidden relative">   <!-- PREVIEW -->
    <div class="absolute top-3 left-3 z-20 … bg-orange-600/90 …" title="Recently uploaded">…NEW…</div>  <!-- optional badge -->
    <div class="… absolute top-3 right-3 z-20 text-xs font-bold …">FHD</div>
    <div class="absolute top-12 right-3 z-20 … " title="Aspect ratio: 16:9">16:9</div>
    <div class="absolute bottom-3 right-3 z-20 text-sm font-bold … bg-black/90 …">9:12</div>   <!-- duration -->
    <div class="absolute inset-0 … opacity-0 group-hover:opacity-100 … z-15">…play icon…</div>
    <!-- native favourite button is injected here on hover:
    <button class="absolute bottom-3 left-3 z-30 p-3 bg-black/80 … hover:text-yellow-400" title="Add to favorites"><svg …/></button> -->
    <div class="w-full h-full relative">
      <img src="https://pmvhavencloud.s3…/thumbnails/<_id>/thumb_lg.webp" alt="<title>" class="w-full h-full object-contain …" loading="lazy">
    </div>
  </div>

  <div class="p-4 space-y-3">
    <div class="flex items-start justify-between gap-2">
      <h3 class="text-base font-semibold text-white line-clamp-2 … flex-1"><title></h3>
      <div class="inline-flex … rounded-full …" role="img" aria-label="Quality Score: 54% …" title="Quality Score: 54% (Bayesian weighted rating)"><svg …/><span>54%</span></div>
    </div>
    <div class="flex items-center justify-between gap-2">   <!-- uploader row -->
      <div class="flex items-center gap-2.5 text-sm … group/uploader …"><div class="w-6 h-6 rounded-full …">G</div><span class="truncate …">uploader</span></div>
    </div>
    <div class="flex items-center justify-between text-xs">   <!-- stats row -->
      <div class="flex items-center gap-3 text-gray-500">
        <div class="flex items-center gap-1"><svg eye/><span>165</span></div>      <!-- views -->
        <div class="flex items-center gap-1"><svg calendar/><span>1h ago</span></div>
      </div>
    </div>
    <div class="flex items-center gap-1.5 flex-wrap">   <!-- tags -->
      <button class="px-2.5 py-1 … text-orange-300 …" title="Search for: #Lesbian"> #Lesbian</button>
      <button class="… " title="Search for: #Goonette"> #Goonette</button>
      <button class="text-xs text-gray-400 …" title="Show all 4 tags">+2</button>
    </div>
    <div class="flex items-center gap-1.5 flex-wrap">   <!-- song chip + content chips -->
      <button class="inline-flex items-center gap-1 px-2 py-0.5 … border-green-400/40 text-green-300 … max-w-[300px] truncate …"
              title="Search for: Charli Xcx, Billie Eilish - Guess"><svg music/><span class="truncate">Charli Xcx, Billie Eilish - Guess</span></button>
      <span class="inline-flex … text-orange-300 …" title="Contains explicit content (nudity)"><svg …/><span>Nudity</span></span>
    </div>
  </div>
</a>
```

## 2. Search card (`?from=search&q=…&cp=0&hot=…`)

Same large-card layout as home, but: no song chip, no tags row guaranteed, uploader name can be empty, and **`data-video-id` ≠ href id**. No `data-pmvbl`.

```html
<a data-v-1db1594b
   href="/video/<slug>_<legacyOldId>?from=search&q=camel&cp=0&hot=17408"
   class="bg-gradient-to-br from-[#1A1A1A] to-[#151515] rounded-xl overflow-hidden border … group hover:-translate-y-1"
   data-video-id="<_id (differs from href id)>">
  <div class="aspect-video bg-[#0F0F0F] overflow-hidden relative">
    <div class="bg-green-600 text-white … absolute top-3 right-3 z-20 …">FHD</div>
    <div class="absolute top-12 right-3 z-20 …" title="Aspect ratio: 16:9">16:9</div>
    <div class="absolute bottom-3 right-3 z-20 text-sm font-bold … bg-black/90 …">3:34</div>
    <div class="absolute inset-0 … group-hover:opacity-100 … z-15">…play icon…</div>
    <!-- native favourite button on hover (same classes as home; this one had no title attribute) -->
    <div class="w-full h-full relative"><img src="…/<mediaId>/thumbnail/webp320_<mediaId>.webp" alt="<title>" class="w-full h-full object-contain …" loading="lazy"></div>
  </div>
  <div class="p-4 space-y-3">
    <div class="flex items-start justify-between gap-2"><h3 class="… line-clamp-2 … flex-1"><title></h3><div class="… rounded-full …" title="Quality Score: 72% …">…72%…</div></div>
    <div class="flex items-center justify-between gap-2"><div class="… group/uploader …"><div class="w-6 h-6 rounded-full …"></div><span class="truncate …"></span></div></div>  <!-- uploader may be empty -->
    <div class="flex items-center justify-between text-xs"><div class="… text-gray-500"> views (eye) + age (calendar) </div></div>
    <div class="flex items-center gap-1.5 flex-wrap"> tag buttons, title="Search for: #tag" … "+3" </div>
    <div class="flex items-center gap-1.5 flex-wrap"> content-warning spans only </div>
  </div>
</a>
```

## 3. Profile card (`?from=user-profile`)

Large card. Extras versus home: "Last seen" badge top-left, a **mute-preview button** bottom-right, uploader is a `<span role="link">` (not a div), more content chips (Extreme, VO). Shown here as captured with the blacklist script's additions.

```html
<a data-v-febe6d23 href="/video/<slug>_<id>?from=user-profile"
   class="bg-gradient-to-br … rounded-xl overflow-hidden border … group hover:-translate-y-1"
   data-video-id="<_id>" data-pmvbl="1">   <!-- data-pmvbl added by blacklist script -->
  <div class="aspect-video bg-[#0F0F0F] overflow-hidden relative">
    <div class="… absolute top-3 right-3 z-20 …" style="">FHD</div>
    <div class="absolute left-3 z-20 … top-3" title="Last seen: Seen 4mo ago" style="">…eye icon + "Seen 4mo ago"…</div>
    <div class="absolute right-3 z-20 … top-12" title="Aspect ratio: 16:9" style="">16:9</div>
    <div class="absolute bottom-3 right-3 z-20 text-sm font-bold … bg-black/90 …" style="">3:35</div>
    <button class="absolute bottom-3 left-3 z-30 p-3 bg-black/80 hover:bg-black/95 backdrop-blur-sm rounded-full … text-white hover:text-yellow-400"
            title="Add to favorites" style="display: none;"><svg star …/></button>      <!-- native favourite; style display:none when not hovered -->
    <button class="absolute bottom-3 right-3 z-30 p-3 bg-black/80 … rounded-full text-white …" title="Mute preview" style="display: none;"><svg volume …/></button>
    <div class="absolute inset-0 … group-hover:opacity-100 … z-15" style="">…play icon…</div>
    <div class="w-full h-full relative"><img src="…/thumbnails/<_id>/thumb_lg.webp" alt="<title>" class="w-full h-full object-contain …" loading="lazy"></div>
  </div>
  <div class="p-4 space-y-3">
    <div class="flex items-start justify-between gap-2"><h3 class="… line-clamp-2 … flex-1"><title></h3><div class="flex-shrink-0"><div class="… rounded-full …" title="Quality Score: 93% …">…</div></div></div>
    <div class="flex items-center justify-between gap-2">
      <span role="link" tabindex="0" aria-label="Go to <uploader>" class="flex items-center gap-2.5 … group/uploader …">
        <div class="w-6 h-6 rounded-full … overflow-hidden relative"><span class="absolute inset-0 …">C</span><img src="…/thumbnails/<uploader>_thumbnail.jpg" …></div>
        <span class="truncate …"><uploader></span>
      </span>
    </div>
    <div class="flex items-center justify-between text-xs">…views (eye) + age (calendar)…</div>
    <div class="flex items-center gap-1.5 flex-wrap">…tag buttons, title="Search for: #Teen"…</div>
    <div class="flex items-center gap-1.5 flex-wrap">
      <button class="… border-green-400/40 text-green-300 …" title="Search for: Nash - Uga"><svg music/><span class="truncate">Nash - Uga</span></button>   <!-- song chip -->
      <span … title="Contains explicit content (nudity)">…Nudity…</span>
      <span … title="Contains extreme content">…Extreme…</span>
      <span … title="Has voice over">…VO…</span>
    </div>
  </div>
  <button type="button" class="pmvbl-btn" data-state="ok" title="Blacklist this song"><svg 3 dots/></button>   <!-- added by blacklist script -->
</a>
```

## 4. Video page: "Recommended" sidebar card (`?from=recommended`)

Compact horizontal card: thumbnail left, text right. No `data-video-id`, no favourite button, no tags/song chip.

```html
<a href="/video/<slug>_<id>?from=recommended"
   class="flex gap-2 hover:bg-[#1A1A1A] p-2 rounded-lg transition-colors group">
  <div class="w-40 aspect-video flex-shrink-0 bg-[#0F0F0F] rounded-lg overflow-hidden relative">   <!-- PREVIEW (160px wide) -->
    <img src="…/<mediaId>/thumbnail/webp320_<mediaId>.webp" alt="<title>" class="w-full h-full object-contain bg-black … group-hover:scale-105" loading="lazy">
    <div class="absolute inset-0 … opacity-0 group-hover:opacity-100 … z-20"><div class="w-8 h-8 rounded-full bg-orange-600/80 …">…play icon…</div></div>
    <div class="absolute bottom-1 right-1 bg-black/80 px-1 py-0.5 rounded text-[10px] text-white">4:45</div>   <!-- duration -->
  </div>
  <div class="flex-1 min-w-0">
    <h4 class="text-white text-sm font-medium line-clamp-2 … mb-1"><title></h4>
    <div class="text-xs text-gray-400 mb-1 truncate">uploader</div>
    <div class="flex items-center gap-2 text-xs text-gray-500"><span>116.2K views</span><span>•</span><span>Jul 16, 2025</span></div>
    <div class="flex items-center gap-1.5 flex-wrap mt-1"><div class="… rounded-full …" role="img" aria-label="Rating badge" style="padding: 3px 6px; font-size: 10px; …"><svg star/><span>96%</span></div></div>
  </div>
</a>
```

## 5. Video page: "More from creator" card (below the video)

Vertical card, no `from=` query, small padding. (Identified from the pasted markup that has `p-2 space-y-1` and no `from` parameter.) No `data-video-id`, no favourite button.

```html
<a data-v-9bad4dab href="/video/<slug>_<id>"
   class="group bg-[#0F0F0F] rounded-lg overflow-hidden border border-[#2A2A2A] hover:border-orange-500/40 …">
  <div class="relative aspect-video bg-[#0A0A0A] overflow-hidden">   <!-- PREVIEW -->
    <img src="…/<mediaId>/thumbnail/webp320_<mediaId>.webp" alt="<title>" class="w-full h-full object-cover … opacity-100 group-hover:scale-110" loading="lazy">
    <div class="absolute inset-0 … opacity-0 group-hover:opacity-100 … z-20"><div class="w-10 h-10 rounded-full bg-orange-600/80 …">…play icon…</div></div>
    <div class="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 bg-black/80 … text-white text-xs font-semibold z-20">3:10</div>   <!-- duration -->
  </div>
  <div class="p-2 space-y-1">
    <h4 class="text-sm font-semibold line-clamp-2 … text-white"><title></h4>
    <div class="flex items-center gap-2 text-xs text-gray-500">
      <span class="flex items-center gap-0.5"><svg eye/> 44.2K</span><span>•</span>
      <span class="flex items-center gap-0.5"><svg clock/> 2025-05-08</span>
    </div>
    <div class="flex items-center gap-1.5 flex-wrap"><div class="… rounded-full …" role="img" aria-label="Rating badge" style="padding: 3px 6px; font-size: 10px; …"><svg star/><span>93%</span></div></div>
  </div>
</a>
```

## 6. Discover card (`?from=discover`)

Same large-card layout as home, plus a "why recommended" **badge** (top-left, `z-30`) and a **reason footer** at the very bottom of the card. Video-id and href id are the same here. Hovering also shows the native favourite and mute buttons (both `display: none` when not hovered).

```html
<a data-v-febe6d23 href="/video/<slug>_<id>?from=discover"
   class="bg-gradient-to-br … rounded-xl overflow-hidden border … group hover:-translate-y-1"
   data-video-id="<_id>">
  <div class="aspect-video bg-[#0F0F0F] overflow-hidden relative">   <!-- PREVIEW -->
    <div data-v-c4e826c9 class="absolute top-2 left-2 px-2 py-1 bg-orange-500/90 … rounded-full text-xs … z-30"
         title="From creators you follow, Matches tags: Anal, Ass shake, …"><svg star/><span class="max-w-[150px] truncate">From creators you follow</span></div>  <!-- reason badge -->
    <div class="… absolute top-3 right-3 z-20 …">QHD</div>
    <div class="absolute right-3 z-20 … top-12" title="Aspect ratio: 2:1">2:1</div>
    <div class="absolute bottom-3 right-3 z-20 text-sm font-bold … bg-black/90 …">13:00</div>
    <button class="absolute bottom-3 left-3 z-30 p-3 … hover:text-yellow-400" title="Add to favorites" style="display: none;"><svg star/></button>
    <button class="absolute bottom-3 right-3 z-30 p-3 …" title="Mute preview" style="display: none;"><svg volume/></button>
    <div class="absolute inset-0 … group-hover:opacity-100 … z-15">…play icon…</div>
    <div class="w-full h-full relative"><img src="…/thumbnails/<_id>/thumb_lg.webp" alt="<title>" class="w-full h-full object-contain …" loading="lazy"></div>
    <!-- added by the watch-later script: <button class="pmvwl-btn [pmvwl-on]" …> -->
  </div>
  <div class="p-4 space-y-3">
    <div class="flex items-start justify-between gap-2"><h3 class="… line-clamp-2 … flex-1"><title></h3><div class="flex-shrink-0"><div class="… rounded-full …" title="Quality Score: 97% …">…97%…</div></div></div>
    <div class="flex items-center justify-between gap-2">
      <span role="link" tabindex="0" aria-label="Go to <uploader>" class="… group/uploader …">…avatar + <uploader>…</span>
    </div>
    <div class="flex items-center justify-between text-xs">…views (eye) + age (calendar)…</div>
    <div class="flex items-center gap-1.5 flex-wrap">…tag buttons, title="Search for: #Anal" … "+3"…</div>
    <div class="flex items-center gap-1.5 flex-wrap">
      <!-- several songs: text is just "5 songs", the full list is only in the title -->
      <button class="inline-flex … border-green-400/40 text-green-300 … max-w-[300px] truncate …"
              title="Search for: Bradeazy, Mike Rezna - Greedy, Chris Lorenzo - Appetite, … Zoso - Don't Stop"><svg music/><span class="flex-shrink-0">5 songs</span></button>
      <span … title="Contains explicit content (nudity)">…Nudity…</span>
    </div>
    <div data-v-c4e826c9 class="mt-2 pt-2 border-t border-[#2A2A2A]">   <!-- reason footer, last child of the p-4 block -->
      <div class="flex items-start gap-1 text-xs text-orange-300"><svg lightbulb/><span class="line-clamp-2">From creators you follow • Matches tags: Anal, Ass shake</span></div>
    </div>
  </div>
</a>
```

## 7. Popular card (`?from=popular`)

Same as the home card, plus a **rank badge** (top-left), an optional **watch-progress bar** (bottom of the preview) and a "N left" chip in the stats row for partly watched videos. Shown as captured with both userscript additions (`data-pmvbl`, `pmvwl-btn`, `pmvbl-btn`).

```html
<a data-v-febe6d23 href="/video/<slug>_<id>?from=popular"
   class="bg-gradient-to-br … rounded-xl overflow-hidden border … group hover:-translate-y-1"
   data-video-id="<_id>" data-pmvbl="1">
  <div class="aspect-video bg-[#0F0F0F] overflow-hidden relative">
    <div data-v-496ec119 class="rank-badge-container absolute top-3 left-3 z-20"><div class="rank-badge rank-gold"><svg trophy/><span class="rank-number">#1</span></div></div>
    <div class="… absolute top-3 right-3 z-20 …">4K</div>
    <div class="absolute right-3 z-20 … top-12" title="Aspect ratio: 16:9">16:9</div>
    <div class="absolute bottom-3 right-3 z-20 text-sm font-bold … bg-black/90 …">2:50</div>
    <button class="absolute bottom-3 left-3 z-30 … " title="Add to favorites" style="display: none;"><svg star/></button>
    <button class="absolute bottom-3 right-3 z-30 … " title="Mute preview" style="display: none;"><svg volume/></button>
    <div class="absolute inset-0 … group-hover:opacity-100 … z-15">…play icon…</div>
    <div class="absolute bottom-0 left-0 right-0 h-1 bg-gray-800/80 z-20"><div class="h-full bg-orange-500 …" style="width: 25%;" title="25% watched"></div></div>  <!-- optional -->
    <div class="w-full h-full relative"><img src="…/thumbnails/<_id>/thumb_lg.webp" alt="<title>" class="w-full h-full object-contain …" loading="lazy"></div>
    <button type="button" class="pmvwl-btn" title="Save to watch later" aria-pressed="false"><svg clock/></button>   <!-- watch-later script -->
  </div>
  <div class="p-4 space-y-3">
    <div class="flex items-start justify-between gap-2"><h3 class="… flex-1"><title></h3><div class="flex-shrink-0"><div class="… rounded-full …" title="Quality Score: 98% …">…</div></div></div>
    <div class="flex items-center justify-between gap-2"><span role="link" tabindex="0" aria-label="Go to <uploader>" class="… group/uploader …">…</span></div>
    <div class="flex items-center justify-between text-xs"><div class="flex items-center gap-3 text-gray-500">
      views (eye) + age (calendar) + <div class="… rounded-lg font-bold …" title="25% watched"><svg clock/><span>3m left</span></div>   <!-- optional -->
    </div></div>
    <div class="flex items-center gap-1.5 flex-wrap">…tag buttons…</div>
    <div class="flex items-center gap-1.5 flex-wrap">
      <button class="… border-green-400/40 text-green-300 …" title="Search for: Pinkii - Top G"><svg music/><span class="truncate">Pinkii - Top G</span></button>
      <span … title="Contains explicit content (nudity)">…Nudity…</span>
    </div>
  </div>
  <button type="button" class="pmvbl-btn" data-state="ok" title="Blacklist this song"><svg 3 dots/></button>   <!-- blacklist script -->
</a>
```

## 8. Trending card (`?from=trending`)

Same as the home card, plus a **rank badge** (top-left, yellow) and a **"rising" badge** (`top-20 right-3`, red, trending-up icon and a number). Song data may be absent: the last row is then present but empty and `style="display: none;"`.

```html
<a data-v-febe6d23 href="/video/<slug>_<id>?from=trending"
   class="bg-gradient-to-br … rounded-xl overflow-hidden border … group hover:-translate-y-1"
   data-video-id="<_id>" data-pmvbl="1">
  <div class="aspect-video bg-[#0F0F0F] overflow-hidden relative">
    <div data-v-9104a7ca class="absolute top-3 left-3 z-20"><div class="px-2.5 py-1 rounded-lg font-bold text-xs … bg-yellow-500 text-black"><svg trophy/><span>#1</span></div></div>
    <div data-v-9104a7ca class="absolute right-3 top-20 px-2 py-1 rounded-lg bg-red-600/90 text-white text-xs font-bold … z-20"><svg trending-up/><span>377</span></div>
    <div class="… absolute top-3 right-3 z-20 …">FHD</div>
    <div class="absolute right-3 z-20 … top-12" title="Aspect ratio: 16:9">16:9</div>
    <div class="absolute bottom-3 right-3 z-20 text-sm font-bold … bg-black/90 …">3:22</div>
    <button class="absolute bottom-3 left-3 z-30 … " title="Add to favorites" style="display: none;"><svg star/></button>
    <button class="absolute bottom-3 right-3 z-30 … " title="Mute preview" style="display: none;"><svg volume/></button>
    <div class="absolute inset-0 … group-hover:opacity-100 … z-15">…play icon…</div>
    <div class="w-full h-full relative"><img src="…/thumbnails/<_id>/thumb_lg.webp" alt="<title>" class="w-full h-full object-contain …" loading="lazy"></div>
    <button type="button" class="pmvwl-btn" …>…</button>   <!-- watch-later script -->
  </div>
  <div class="p-4 space-y-3">
    <div class="flex items-start justify-between gap-2"><h3 class="… flex-1"><title></h3><div class="flex-shrink-0"><div class="… rounded-full …" title="Quality Score: 96% …">…</div></div></div>
    <div class="flex items-center justify-between gap-2"><span role="link" tabindex="0" aria-label="Go to <uploader>" class="… group/uploader …">…</span></div>
    <div class="flex items-center justify-between text-xs">…views (eye) + age (calendar)…</div>
    <div class="flex items-center gap-1.5 flex-wrap">…tag buttons, "+3"…</div>
    <div class="flex items-center gap-1.5 flex-wrap" style="display: none;"><!----><!----></div>   <!-- no song / content chips -->
  </div>
  <button type="button" class="pmvbl-btn" data-state="none" aria-disabled="true" title="No song listed for this video"><svg 3 dots/></button>   <!-- blacklist script -->
</a>
```
