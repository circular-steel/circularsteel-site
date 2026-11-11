const markdownIt = require("markdown-it");
const md = markdownIt({ html: false, linkify: true });

module.exports = function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/images");
  eleventyConfig.addPassthroughCopy("admin");
  eleventyConfig.addPassthroughCopy("src/files");

  // For CMS "markdown" widget fields stored as plain strings in JSON data
  // (e.g. pages.about.body) - .md content files get this for free from
  // Eleventy's own template engine, but a JSON string field doesn't.
  eleventyConfig.addFilter("markdown", (content) => md.render(content || ""));

  eleventyConfig.addCollection("events", (collectionApi) =>
    collectionApi.getFilteredByTag("events").sort((a, b) => b.data.year - a.data.year)
  );

  eleventyConfig.addCollection("sponsors", (collectionApi) =>
    collectionApi.getFilteredByTag("sponsors")
  );

  eleventyConfig.addCollection("tiers", (collectionApi) =>
    collectionApi.getFilteredByTag("tiers").sort((a, b) => (a.data.order || 99) - (b.data.order || 99))
  );

  // Case-insensitive lookup of a tier's order/colour by name, with safe
  // fallbacks so an unrecognised tier name never breaks a build.
  function findTier(tiersList, tierName) {
    if (!tierName) return null;
    return (tiersList || []).find(
      (t) => (t.data.name || "").toLowerCase() === tierName.toLowerCase()
    );
  }

  // Given an event's own `sponsors` list ([{ sponsor: slug, tier, note }, ...]),
  // resolve each entry to the full sponsor profile so templates can link to it.
  // Sorts using the order defined on each tier in the Tiers collection (CMS-managed).
  eleventyConfig.addFilter("resolveSponsors", (sponsorRefs, allSponsors, tiersList) => {
    if (!sponsorRefs) return [];
    return sponsorRefs
      .map((ref) => {
        const profile = allSponsors.find((s) => s.data.slug === ref.sponsor);
        if (!profile) return null;
        return { profile, tier: ref.tier, note: ref.note };
      })
      .filter(Boolean)
      .sort((a, b) => {
        const orderA = (findTier(tiersList, a.tier) || {}).data?.order ?? 99;
        const orderB = (findTier(tiersList, b.tier) || {}).data?.order ?? 99;
        return orderA - orderB;
      });
  });

  eleventyConfig.addFilter("tierColor", (tierName, tiersList) => {
    const tier = findTier(tiersList, tierName);
    return tier ? tier.data.color : "#5a6a85";
  });

  // Second stop for the tier's gradient ribbon - falls back to the same
  // colour twice (a flat "gradient") if a tier was never given one.
  eleventyConfig.addFilter("tierColor2", (tierName, tiersList) => {
    const tier = findTier(tiersList, tierName);
    return tier ? tier.data.color2 || tier.data.color : "#5a6a85";
  });

  // Tiers are named with their Element in the CMS ("UK Gold", "USA Silver",
  // "Playbook Lead") so two same-named tiers at different Elements never
  // collide - but the page itself already establishes which Element you're
  // looking at, so the visible label drops that leading word.
  eleventyConfig.addFilter("displayTier", (tierName) => {
    if (!tierName) return "";
    for (const prefix of ["UK ", "USA ", "Playbook "]) {
      if (tierName.startsWith(prefix)) return tierName.slice(prefix.length);
    }
    return tierName;
  });

  // Reverse lookup: every event a given sponsor (by slug) appears in, with
  // the tier/note they had at that specific event.
  eleventyConfig.addFilter("byRegion", (events, region) =>
    (events || []).filter((e) => e.data.region === region)
  );

  eleventyConfig.addFilter("excludeUpcoming", (events) =>
    (events || []).filter((e) => e.data.status !== "upcoming")
  );

  eleventyConfig.addFilter("firstUpcoming", (events) =>
    (events || []).find((e) => e.data.status === "upcoming") || null
  );

  // All upcoming events, soonest first - drives the homepage schedule.
  eleventyConfig.addFilter("upcomingEvents", (events) =>
    (events || [])
      .filter((e) => e.data.status === "upcoming")
      .sort((a, b) => new Date(a.data.date) - new Date(b.data.date))
  );

  // White or ink, whichever reads better on the first stop of a tier's
  // gradient (the ribbon label sits over that end).
  eleventyConfig.addFilter("tierTextColor", (tierName, tiersList) => {
    const tier = findTier(tiersList, tierName);
    const hex = ((tier && tier.data.color) || "#5a6a85").replace("#", "");
    const lin = (i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const lum = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
    // Pick whichever of white / ink gives the higher contrast ratio.
    const inkLum = 0.011; // #0d1b33
    const onInk = (lum + 0.05) / (inkLum + 0.05);
    const onWhite = 1.05 / (lum + 0.05);
    return onInk > onWhite ? "#0d1b33" : "#ffffff";
  });

  // Short badge for the downloads register: PDF, DOC, or LINK for anything
  // that isn't a recognisable file.
  eleventyConfig.addFilter("fileType", (url) => {
    const m = /\.([a-z0-9]{2,4})(?:[?#].*)?$/i.exec(url || "");
    const ext = m ? m[1].toLowerCase() : "";
    if (ext === "pdf") return "PDF";
    if (["doc", "docx"].includes(ext)) return "DOC";
    if (["xls", "xlsx"].includes(ext)) return "XLS";
    if (["ppt", "pptx"].includes(ext)) return "PPT";
    return "LINK";
  });

  // Sponsors (with a logo) who've appeared on at least one event in the
  // given region - for the region-scoped logo marquee on /uk/ and /usa/.
  eleventyConfig.addFilter("sponsorsForRegion", (sponsors, events, region) => {
    const slugs = new Set();
    (events || [])
      .filter((e) => e.data.region === region)
      .forEach((e) => (e.data.sponsors || []).forEach((ref) => slugs.add(ref.sponsor)));
    return (sponsors || []).filter((s) => s.data.logo && slugs.has(s.data.slug));
  });

  // A nav item is "current" if it's the exact page, or (for anything but
  // Home) the current page's URL sits underneath it - so /uk/2026/ still
  // highlights the UK nav item, not just /uk/ itself.
  eleventyConfig.addFilter("isActiveNav", (pageUrl, itemUrl) => {
    if (pageUrl === itemUrl) return true;
    if (itemUrl === "/") return false;
    return pageUrl.startsWith(itemUrl);
  });

  eleventyConfig.addFilter("niceDate", (isoString) => {
    if (!isoString) return "";
    const d = new Date(isoString);
    if (isNaN(d)) return "";
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  });

  // The Events CMS field allows either a real date or free text ("e.g.
  // 2026-06-24 or a text description"). An unquoted YYYY-MM-DD in the
  // frontmatter gets parsed by YAML into a real JS Date object before this
  // filter ever sees it - left alone, Nunjucks prints that via its raw
  // toString() ("Wed Jun 23 2027 01:00:00 GMT+0100..."). Only reformat
  // when it's actually a Date; any free-text string passes through as-is.
  // Optional second argument is the event's region: USA events print the
  // date the US way ("April 13, 2027"), everything else day-first.
  eleventyConfig.addFilter("eventDate", (value, region) => {
    if (!value) return "";
    if (!(value instanceof Date)) return value;
    if (isNaN(value)) return "";
    const locale = region === "usa" ? "en-US" : "en-GB";
    return value.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  });

  // The two halves of the schedule's date block: "23" and "Jun 2027".
  eleventyConfig.addFilter("eventDay", (value) => {
    if (!(value instanceof Date) || isNaN(value)) return "";
    return String(value.getUTCDate());
  });
  eleventyConfig.addFilter("eventMonthYear", (value) => {
    if (!(value instanceof Date) || isNaN(value)) return "";
    return value.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  });

  eleventyConfig.addFilter("withLogo", (sponsors) =>
    (sponsors || []).filter((s) => s.data.logo)
  );

  // Splits a list roughly in half, for the two-row logo marquee.
  eleventyConfig.addFilter("splitInHalf", (arr) => {
    const list = arr || [];
    const mid = Math.ceil(list.length / 2);
    return [list.slice(0, mid), list.slice(mid)];
  });

  // Repeats a marquee row's logos enough times that the strip always
  // overflows its container - with only 2-3 logos, one or two copies
  // leaves visible empty space (looks left-aligned); this pads it out
  // so it never runs dry, and self-corrects as more logos are added.
  // `repeats` is handed back so the CSS animation can loop by exactly
  // 1/repeats of the track's width, however many copies that turns out
  // to be.
  eleventyConfig.addFilter("marqueeRow", (arr) => {
    const list = arr || [];
    if (!list.length) return { items: [], repeats: 1 };
    const targetCount = 16;
    const repeats = Math.max(2, Math.ceil(targetCount / list.length));
    const items = [];
    for (let i = 0; i < repeats; i++) items.push(...list);
    return { items, repeats };
  });

  eleventyConfig.addFilter("eventsForSponsor", (events, sponsorSlug) => {
    const rows = [];
    events.forEach((event) => {
      (event.data.sponsors || []).forEach((ref) => {
        if (ref.sponsor === sponsorSlug) {
          rows.push({ event, tier: ref.tier, note: ref.note });
        }
      });
    });
    return rows.sort((a, b) => b.event.data.year - a.event.data.year);
  });

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
  };
};
