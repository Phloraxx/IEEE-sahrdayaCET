import { expect, test } from "@playwright/test";

test.describe("Infinia showcase and independent Altair archive", () => {
  test("serves the showcase, distinct editions and native workshop content without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL: test.info().project.use.baseURL });
    const page = await context.newPage();
    try {
      await page.goto("/infinia");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Beyond boundaries. Into possibilities.");
      await expect(page.getByRole("heading", { name: "Meet me at Sahrdaya." })).toBeVisible();
      await expect(page.getByRole("heading", { name: "The lab opens soon." })).toBeVisible();
      await expect(page.locator("#announce")).toHaveText("Artist and speaker lineups coming soon.");
      await expect(page.locator("#end")).toContainText("Registration coming soon");
      await expect(page.locator(".dayFallback h3")).toHaveText(["Day 01", "Day 02"]);
      await expect(page.locator("video, #timeline, .infinia-stat-grid")).toHaveCount(0);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://ieeesahrdaya.com/infinia");
      await page.getByRole("navigation", { name: "Festival" }).getByRole("link", {name: "Programme"}).click();
      await expect(page.locator("#daysTitle")).toBeInViewport();
      await page.goto("/infinia/2025");
      const footer = page.getByRole("contentinfo");
      await expect(footer.getByRole("navigation", { name: "Branch and attendee links" })).toBeVisible();
      await expect(footer.getByRole("link", { name: "Verify a certificate", exact: true })).toHaveAttribute("href", "/verify");
      await expect(footer.getByRole("img", { name: "IEEE Kerala Section", exact: true })).toHaveCount(1);
      await expect(page.locator(".infinia-stat-grid dd")).toHaveText(["400+", "70", "15", "10+"]);
      await expect(page.locator(".infinia-vitals-stats dd")).toHaveText(["724", "270+", "150+", "12"]);
      await expect(page.getByText(/Registrations are separate from Infinia 2.0 attendance/)).toBeVisible();
      const workshop = page.locator(".infinia-workshop-grid article").first();
      await expect(workshop.locator("details")).toHaveCount(0);
      await expect(workshop.getByText(/63 attendees/)).toBeVisible();
      await page.getByRole("navigation", { name: "Infinia editions" }).getByRole("link", { name: /TechX Infinia/ }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("TechX Infinia");
      await expect(page.locator(".infinia-video-chapter h2")).toHaveText(["Robot football."]);
      const editions = page.getByRole("navigation", { name: "Infinia editions" });
      await expect(editions.getByRole("link")).toHaveText(["Altair archive", "Infinia 2.02025", "TechX Infinia2024"]);
      await editions.getByRole("link", { name: /TechX Infinia/ }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("TechX Infinia");
      await expect(page.locator(".infinia-track-list h3")).toHaveCount(9);
      await expect(page.locator(".infinia-stat-grid")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Read the 2024 event recap", exact: true })).toHaveCount(0);
      await page.getByRole("link", { name: "Altair archive", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Altair");
      await expect(page.getByText("2023 programme", { exact: true })).toBeVisible();
      await expect(page.getByText("11–13 November 2022", { exact: true })).toBeVisible();
    } finally { await context.close(); }
  });

  test("festival links ease, focus the destination and yield to the visitor", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/infinia#start");
    await expect(page.locator(".infinia3.enhanced")).toBeAttached();
    const nav = page.getByRole("navigation", {name:"Festival"});
    await nav.getByRole("link", {name:"Programme"}).click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await page.mouse.wheel(0, -100);
    await expect(page.locator("#days")).not.toBeInViewport();
    await nav.getByRole("link", {name:"Campus"}).click();
    await expect(page.locator("#campus")).toBeFocused();
    await expect(page.locator("#campusTitle")).toBeInViewport();
    await expect(page).toHaveURL(/\/infinia#campus$/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator('footer a[href="#start"]').click();
    await expect(page.locator('#start')).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toEqual(0);
    await nav.getByRole('link', {name:'Programme'}).click();
    await page.locator('#days .switch button').last().click();
    await expect(page.locator('#agenda .session')).toHaveCount(4);
    await page.locator('#agenda a[href="#workshop"]').click();
    await expect(page.locator('#workshop')).toBeFocused();
    await expect(page.locator("#decode")).toHaveAccessibleName("The lab opens soon.");
    await expect(page.locator("#os, #enlarge")).toHaveCount(0);
    await page.locator("#saveLab").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#saveLab")).toBeFocused();
    await expect(page.locator("#workshopNote")).toHaveText(/No seat reserved/);
  });

  test("a programme link stays aligned as the campus and session cards load", async ({ page }) => {
    await page.goto("/infinia#days");
    await expect(page.locator(".infinia3.enhanced")).toBeAttached();
    await expect(page.locator("#scene canvas.vista")).toHaveCount(2);
    await expect.poll(() => page.locator("#days").evaluate(el =>
      Math.abs(el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).scrollMarginTop))
    )).toBeLessThan(2);
    await expect(page.locator("#gate")).not.toBeVisible();
  });

  test("each opening phrase has its own beat before the portal opens", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/infinia", { waitUntil: "domcontentloaded" });
    const beats = await page.locator(".intro #gate").evaluate(gate => {
      const animations = gate.getAnimations({ subtree: true });
      return [650, 1067, 1068, 1900, 2083, 2084, 2750].map(time => {
        for (const animation of animations) {
          animation.pause();
          animation.currentTime = time;
        }
        return Array.from(gate.querySelectorAll("b")).filter(word => {
          const style = getComputedStyle(word);
          return style.visibility === "visible" && Number(style.opacity) > 0;
        }).map(word => word.textContent);
      });
    });
    expect(beats).toEqual([
      ["Beyond."], [], ["Boundaries."], ["Boundaries."], [], ["Into possibilities."], ["Into possibilities."],
    ]);
  });

  for (const width of [390, 1440]) {
    test(`the intro emblem lands on the wordmark at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto("/infinia", { waitUntil: "domcontentloaded" });
      const error = await page.locator(".infinia3.intro").evaluate(host => {
        for (const animation of host.querySelector("#gate")!.getAnimations({ subtree: true })) {
          animation.pause();
          animation.currentTime = 3900;
        }
        const mark = host.querySelector("#mark")!.getBoundingClientRect();
        const logo = host.querySelector(".festivalMark")!.getBoundingClientRect();
        return Math.max(
          Math.abs(mark.left - logo.left - logo.width * 10 / 1755),
          Math.abs(mark.top - logo.top),
          Math.abs(mark.height - logo.height),
        );
      });
      expect(error).toBeLessThan(2);
      await page.keyboard.press("Escape");
      await expect(page.locator("#gate")).toBeHidden();
      await expect(page.locator(".festivalMark")).toHaveCSS("clip-path", "none");
    });
  }

  test("the intro hands off to the hero and respects reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/infinia", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".intro #portal")).toBeVisible();
    await expect(page.locator("#gate")).toBeHidden({ timeout: 6000 });
    await expect(page.locator("#start .go")).toHaveCSS("opacity", "1");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await expect(page.locator(".infinia3.enhanced")).toBeAttached();
    await expect(page.locator("#gate")).toBeHidden();
  });

  test("aligns the festival logos with the branch dock and opens the labelled workshop archive", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/infinia");
    await expect(page.locator(".infinia3.intro.enhanced #gate")).toBeVisible();
    await page.locator("#gate").click();
    await expect(page.locator("#gate")).toBeHidden();
    await expect(page.locator("#start .go")).toHaveCSS("opacity", "1");
    await page.locator("#replay").click();
    await expect(page.locator(".infinia3.intro.enhanced")).toBeAttached();
    await expect(page.getByRole("button", { name: "Skip intro" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator("#gate")).toBeHidden();
    for (const width of [768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const centres = await page.locator(".branch-nav, #start header img").evaluateAll(nodes => nodes.map(node => {
        const box = node.getBoundingClientRect();
        return box.top + box.height / 2;
      }));
      expect(centres).toHaveLength(3);
      expect(Math.max(...centres) - Math.min(...centres)).toBeLessThan(1);
    }
    const archive = page.getByRole("group", { name: /Workshop archive.*INFINIA 2.0, 2025/ });
    await expect(archive.getByRole("link")).toHaveCount(3);
    const photo = archive.getByRole("link", { name: /UIXOR/ });
    await photo.click();
    const dialog = page.getByRole("dialog", { name: /UIXOR.*2025/ });
    await expect(dialog.getByRole("img")).toHaveAttribute("src", /2025-uixor-workshop.webp$/);
    await page.keyboard.press("Escape");
    await expect(photo).toBeFocused();
  });

  test("the hub opens without the old festival reel", async ({ page }) => {
    const requests: string[] = [];
    page.on("request", request => { if (/infinia-reel\.(webm|mp4)/.test(request.url())) requests.push(request.url()); });
    await page.goto("/infinia");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Beyond boundaries. Into possibilities.");
    await expect(page.locator(".festival-cover, .festival-film-control")).toHaveCount(0);
    await expect(page.locator("#campusTitle")).toBeAttached();
    expect(requests).toEqual([]);
  });

  test("plays sequential scenes, follows scroll and suspends inactive footage", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/infinia/2024");
    const hero = page.locator(".infinia-hero");
    const car = hero.locator(".infinia-hero-panel-car video");
    await expect(car).toHaveCount(1);
    await expect(hero.locator("video")).toHaveCount(3);
    await expect.poll(() => hero.locator("video").evaluateAll(elements => elements.every(element => !(element as HTMLVideoElement).paused))).toBe(true);
    await expect(page.locator(".infinia-video-chapter video")).toHaveCount(0);
    await expect.poll(() => car.evaluate(element => !(element as HTMLVideoElement).paused)).toBe(true);
    await expect.poll(() => car.evaluate(element => [(element as HTMLVideoElement).videoWidth, (element as HTMLVideoElement).videoHeight])).toEqual([1080, 1920]);
    await expect(hero.getByText("Lanterns, RC cars and flight at TechX Infinia, 2024", { exact: true })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 180));
    await expect.poll(() => hero.locator(".infinia-scene-progress span").evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).a)).toBeGreaterThan(.2);
    expect(await hero.locator(".infinia-hero-stage").evaluate(element => Math.round(element.getBoundingClientRect().top))).toBe(0);
    await hero.getByRole("button", { name: "Pause hero films", exact: true }).click();
    await expect.poll(() => hero.locator("video").evaluateAll(elements => elements.every(element => (element as HTMLVideoElement).paused))).toBe(true);
    await hero.getByRole("link", { name: "See it in motion", exact: true }).click();
    await expect(page).toHaveURL(/#expo-floor$/);
    const robot = page.locator("#expo-floor video");
    await expect.poll(() => robot.evaluate(element => !(element as HTMLVideoElement).paused)).toBe(true);
    await expect.poll(() => robot.evaluate(element => [(element as HTMLVideoElement).videoWidth, (element as HTMLVideoElement).videoHeight])).toEqual([1920,1080]);
    await expect.poll(() => car.evaluate(element => (element as HTMLVideoElement).paused)).toBe(true);
    await expect(page.locator("#flight-demo, #lantern-fest")).toHaveCount(0);
    await expect.poll(() => page.locator(".infinia-scene-media video").evaluateAll(elements => elements.filter(element => !(element as HTMLVideoElement).paused).length)).toBe(1);
    await page.locator("#expo-floor").getByRole("link", { name: "Explore the programme", exact: true }).click();
    await expect(page).toHaveURL(/#experience$/);
    await expect.poll(() => robot.evaluate(element => (element as HTMLVideoElement).paused)).toBe(true);
    await page.evaluate(() => window.scrollTo(0,0));
    await expect(hero.getByRole("button", { name: "Play hero films", exact: true })).toBeVisible();
    await expect.poll(() => car.evaluate(element => (element as HTMLVideoElement).paused)).toBe(true);
    await hero.getByRole("button", { name: "Play hero films", exact: true }).click();
    await expect.poll(() => car.evaluate(element => !(element as HTMLVideoElement).paused)).toBe(true);
    for (const video of await page.locator(".infinia-scene-media video").all()) {
      expect(await video.evaluate(element => (element as HTMLVideoElement).muted && (element as HTMLVideoElement).loop)).toBe(true);
      await expect(video).toHaveAttribute("playsinline", "");
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".infinia-scene-media video")).toHaveCount(0);
    await expect(hero.locator("img").first()).toBeVisible();
    await page.goto("/infinia/2025");
    await expect(page.locator("video, .infinia-video-chapter")).toHaveCount(0);
    await expect(page.locator(".infinia-hero img")).toHaveAttribute("src", /2025/);
  });

  test("pauses on page hiding and handles rejected autoplay with a usable play button", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/infinia/2024");
    const video = page.locator(".infinia-hero-panel-car video");
    await expect.poll(() => video.evaluate(element => !(element as HTMLVideoElement).paused)).toBe(true);
    await page.evaluate(() => { Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"}); document.dispatchEvent(new Event("visibilitychange")); });
    await expect.poll(() => page.locator(".infinia-hero video").evaluateAll(elements => elements.every(element => (element as HTMLVideoElement).paused))).toBe(true);
    await page.evaluate(() => { Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"}); document.dispatchEvent(new Event("visibilitychange")); });
    await expect.poll(() => video.evaluate(element => !(element as HTMLVideoElement).paused)).toBe(true);
    await page.addInitScript(() => { HTMLMediaElement.prototype.play = function() { return Promise.reject(new DOMException("Autoplay declined", "NotAllowedError")); }; });
    await page.reload();
    await expect(page.locator(".infinia-hero video")).toHaveCount(3);
    await expect(page.getByRole("button", {name:"Play hero films",exact:true})).toBeVisible();
    await expect(page.locator(".infinia-hero img").first()).toBeVisible();
    await page.locator(".infinia-hero").getByRole("link", {name:"Explore the programme",exact:true}).click();
    await expect(page).toHaveURL(/#experience$/);
  });

  test("uses one background stream on mobile and no video download in data-saving mode", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference", baseURL: test.info().project.use.baseURL });
    try {
      const page = await context.newPage();
      await page.goto("/infinia/2024");
      await expect(page.locator(".infinia-hero video")).toHaveCount(1);
      await expect(page.getByRole("button", { name: "Pause hero films", exact: true })).toBeVisible();
      await page.getByRole("link", {name:"See it in motion",exact:true}).click();
      await expect.poll(() => page.locator("#expo-floor video").evaluate(element => !(element as HTMLVideoElement).paused)).toBe(true);
      await expect.poll(() => page.locator(".infinia-scene-media video").evaluateAll(elements => elements.filter(element => !(element as HTMLVideoElement).paused).length)).toBe(1);
      expect(await page.locator("#expo-floor .infinia-scene-stage").evaluate(element => getComputedStyle(element).position)).not.toBe("sticky");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await page.addInitScript(() => Object.defineProperty(navigator, "connection", {
        configurable: true, value: Object.assign(new EventTarget(), { saveData: true, effectiveType: "4g" }),
      }));
      const requests: string[] = [];
      page.on("request", request => { if (/techx-2024-(film-\d|robot-football)\.(webm|mp4)/.test(request.url())) requests.push(request.url()); });
      await page.reload();
      await page.getByRole("button", { name: "Open more navigation", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Site navigation", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator(".infinia-scene-media video")).toHaveCount(0);
      await page.getByRole("link", {name:"See it in motion",exact:true}).click();
      await expect(page.locator("#expo-floor img")).toBeVisible();
      await expect(page.locator(".infinia-scene-media video")).toHaveCount(0);
      expect(requests).toEqual([]);
    } finally { await context.close(); }
  });

  test("retains the photo, story and film link if background playback fails", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.route("**/media/infinia/techx-2024-film-*", route => route.abort());
    await page.goto("/infinia/2024");
    const hero = page.locator(".infinia-hero");
    await expect(page.getByRole("button", { name: "Open more navigation", exact: true })).toBeVisible();
    await expect(hero.locator("video")).toHaveCount(0);
    await expect(hero.locator("img").first()).toBeVisible();
    await expect(hero.getByRole("heading", { level: 1 })).toHaveText("TechX Infinia");
    await expect(hero.getByRole("link", { name: "Watch the 2024 film", exact: true })).toHaveAttribute("href", "/infinia/2024#film");
    await hero.getByRole("link", { name: "Explore the programme", exact: true }).click();
    await expect(page).toHaveURL(/#experience$/);
  });

  test("keeps scene controls reachable on short desktops and visible during tall desktop pins", async ({ page }) => {
    await page.emulateMedia({reducedMotion:"no-preference"});
    for (const height of [740,900]) for (const width of [1440,1760]) {
      await page.setViewportSize({width,height});
      await page.goto("/infinia/2024");
      const stage = page.locator(".infinia-hero-stage");
      await expect(page.getByRole("button",{name:"Pause hero films",exact:true})).toBeVisible();
      expect(await stage.evaluate(element => getComputedStyle(element).position)).toBe(height < 850 ? "relative" : "sticky");
      const caption = page.locator(".infinia-hero-caption");
      if (height < 850) await caption.scrollIntoViewIfNeeded();
      expect(await caption.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(height);
      await page.getByRole("link",{name:"See it in motion",exact:true}).click();
      const controls = page.locator("#expo-floor .infinia-scene-caption");
      if (height < 850) await controls.scrollIntoViewIfNeeded();
      const bounds = await controls.evaluate(element => ({top:element.getBoundingClientRect().top,bottom:element.getBoundingClientRect().bottom}));
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.bottom).toBeLessThanOrEqual(height);
    }
  });

  test("restores three portrait panels with rainbow type, safe motion and curved controls", async ({page}) => {
    for (const width of [390,1440]) {
      await page.setViewportSize({width,height:900});
      await page.emulateMedia({reducedMotion:"reduce"});
      await page.goto("/infinia/2024");
      const hero=page.locator(".infinia-hero");
      await expect(hero.locator(".infinia-hero-panel")).toHaveCount(3);
      await expect(hero.locator("video")).toHaveCount(0);
      for(const panel of await hero.locator(".infinia-hero-panel").all()) {
        const rect=await panel.boundingBox();
        expect(rect!.height).toBeGreaterThan(rect!.width);
        expect(await panel.locator("img").evaluate(e=>(e as HTMLImageElement).naturalWidth)).toBe(1080);
      }
      const word=hero.locator(".infinia-rainbow-word");
      expect(await word.evaluate(e=>getComputedStyle(e).backgroundImage)).toContain("linear-gradient");
      expect(await word.evaluate(e=>getComputedStyle(e).animationName)).toBe("none");
      expect(parseFloat(await hero.locator(".infinia-hero-enter").evaluate(e=>getComputedStyle(e).borderRadius))).toBeGreaterThan(30);
      for(const selector of ["#expo-floor"]) {
        const stage=page.locator(`${selector} .infinia-scene-stage`);
        const frame=await stage.boundingBox();
        const media=await stage.locator(".infinia-scene-media").boundingBox();
        expect(media!.width).toBeGreaterThanOrEqual(frame!.width-1);
        expect(media!.height).toBeGreaterThanOrEqual(frame!.height-1);
      }
    }
    await page.setViewportSize({width:1440,height:900});
    await page.emulateMedia({reducedMotion:"no-preference"});
    await page.goto("/infinia/2024");
    await expect(page.getByRole("button",{name:"Pause hero films",exact:true})).toBeVisible();
    const car=page.locator(".infinia-hero-panel-car");
    await expect.poll(() => page.locator(".infinia-rainbow-word").evaluate(e=>getComputedStyle(e).animationPlayState)).toBe("running");
    const before=(await car.boundingBox())!.width;
    await page.evaluate(()=>window.scrollTo(0,220));
    await expect.poll(async()=>(await car.boundingBox())!.width).toBeGreaterThan(before*1.5);
    await page.getByRole("button",{name:"Pause hero films",exact:true}).click();
    const stopped=(await car.boundingBox())!.width;
    await page.evaluate(()=>window.scrollTo(0,300));
    expect((await car.boundingBox())!.width).toBeCloseTo(stopped,0);
  });

  test("uses each background clip once and loads the scoped display face", async ({page,request}) => {
    await page.setViewportSize({width:1440,height:900});
    for (const path of ["/infinia/2024"]) {
      await page.goto(path);
      const hero=page.locator(".infinia-hero");
      await expect(hero.locator("video")).toHaveCount(3);
      await hero.getByRole("link",{name:"See it in motion",exact:true}).click();
      await expect(page.locator("#expo-floor video")).toHaveCount(1);
      const sources=await page.locator(".infinia-scene-media video").evaluateAll(elements=>elements.map(element=>element.querySelector("source")!.getAttribute("src")));
      expect(sources).toHaveLength(4);
      expect(new Set(sources).size).toBe(4);
      await expect(page.locator(".infinia-video-chapter")).toHaveCount(1);
      await expect(page.locator("#flight-demo,#lantern-fest")).toHaveCount(0);
      await expect(page.locator('link[rel="preload"][as="font"]')).toHaveAttribute("href","/fonts/infinia/bricolage-grotesque-latin-display.woff2");
      await expect.poll(()=>page.evaluate(()=>document.fonts.check('800 96px "Infinia Display"'))).toBe(true);
      expect(await hero.locator("h1").evaluate(e=>getComputedStyle(e).fontFamily)).toContain("Infinia Display");
    }
    const font=await request.get("/fonts/infinia/bricolage-grotesque-latin-display.woff2");
    expect(font.status()).toBe(200);
    expect((await font.body()).subarray(0,4).toString()).toBe("wOF2");
    await page.goto("/");
    await expect(page.locator('link[href="/fonts/infinia/bricolage-grotesque-latin-display.woff2"]')).toHaveCount(0);
  });

  test("keeps film metadata readable even over a white video frame", async ({page}) => {
    await page.goto("/infinia/2024");
    const contrast=await page.locator(".infinia-hero-meta a, .infinia-hero-meta>span, .infinia-scene-top>span").evaluateAll(elements=>elements.map(element=>{
      const style=getComputedStyle(element);
      const channels=(color:string)=>(color.match(/[\d.]+/g) ?? []).map(Number);
      const foreground=channels(style.color),background=channels(style.backgroundColor);
      const alpha=background[3] ?? 1;
      const brightest=background.slice(0,3).map(channel=>channel*alpha+255*(1-alpha));
      const luminance=(rgb:number[])=>rgb.map(channel=>channel/255).map(channel=>channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4).reduce((sum,channel,index)=>sum+channel*[.2126,.7152,.0722][index]!,0);
      const a=luminance(foreground.slice(0,3)),b=luminance(brightest);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    }));
    expect(contrast).toHaveLength(4);
    for(const ratio of contrast) expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test("keeps expo overlay content inside the footage and preserves usable controls", async ({page}) => {
    await page.setViewportSize({width:1440,height:900});
    await page.goto("/infinia/2024");
    await page.getByRole("link",{name:"See it in motion",exact:true}).click();
    const chapter = page.locator("#expo-floor");
    await expect(chapter.getByRole("button",{name:"Pause expo floor film",exact:true})).toBeVisible();
    const media = await chapter.locator(".infinia-scene-media").boundingBox();
    const copy = await chapter.locator(".infinia-scene-copy").boundingBox();
    expect(media).not.toBeNull(); expect(copy).not.toBeNull();
    expect(copy!.x).toBeGreaterThanOrEqual(media!.x);
    expect(copy!.x+copy!.width).toBeLessThanOrEqual(media!.x+media!.width);
    expect(copy!.y).toBeGreaterThanOrEqual(media!.y);
    expect(copy!.y+copy!.height).toBeLessThanOrEqual(media!.y+media!.height);
    await chapter.getByRole("button",{name:"Pause expo floor film",exact:true}).click();
    await expect(chapter.getByRole("button",{name:"Play expo floor film",exact:true})).toBeVisible();
  });

  test("preserves legacy links with permanent redirects and rejects unknown editions", async ({ request }) => {
    for (const [from, to] of [
      ["/flagships", "/infinia"],
      ["/flagships/infinia", "/infinia"],
      ["/flagships/infinia/2025", "/infinia/2025"],
      ["/flagships/infinia/2024", "/infinia/2024"],
    ]) {
      const response = await request.get(from!, { maxRedirects: 0 });
      expect(response.status()).toBe(301);
      expect(response.headers().location).toBe(to);
    }
    for (const path of ["/infinia/2099", "/flagships/unknown", "/flagships/infinia/2099", "/flagships/altair/2025"])
      expect((await request.get(path)).status()).toBe(404);
  });

  test("keeps canonical metadata and media tied to each edition", async ({ page }) => {
    for (const [path, title, year] of [
      ["/infinia/2025", "Infinia 2.0", "2025"],
      ["/infinia/2024", "TechX Infinia", "2024"],
      ["/flagships/altair/2023", "Altair 2.0", "2023"],
      ["/flagships/altair/2022", "Altair", "2022"],
    ]) {
      await page.goto(path!);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title!);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://ieeesahrdaya.com${  path}`);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", `https://ieeesahrdaya.com${  path}`);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", new RegExp(`-${  year  }-`));
      // Infinia's explicitly labelled next-edition card is separate from this chapter's gallery.
      const images = await page.locator(path!.startsWith("/infinia") ? ".infinia-photo-grid img" : "main img").evaluateAll(elements => elements.map(element => element.getAttribute("src")));
      for (const src of images) expect(src).toContain(year!);
      if (year === "2023") await expect(page.getByText(/announced in the Altair 2.0 brochure/)).toBeVisible();
    }
  });

  test("opens full posters and returns keyboard focus when dismissed", async ({ page }) => {
    await page.goto("/infinia/2025");
    await expect(page.getByRole("button", { name: "Open more navigation", exact: true })).toBeVisible();
    const trigger = page.getByRole("link", { name: /^View original poster — AEGIS · Agentic AI$/ });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "AEGIS · Agentic AI", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("img")).toHaveAttribute("src", "/media/infinia/2025-aegis-poster.webp");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const photo = page.getByRole("link", { name: "View The opening ceremony · 2025", exact: true });
    await photo.click();
    await expect(page.getByRole("dialog", { name: "The opening ceremony · 2025", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Close image", exact: true }).click();
    await expect(photo).toBeFocused();
  });

  test("keeps the 2024 film user-initiated and playable with a text alternative", async ({ page, request }) => {
    await page.goto("/infinia/2024#film");
    const video = page.locator("#film video");
    await expect(video).toHaveAttribute("preload", "none");
    await expect(video).not.toHaveAttribute("autoplay");
    await expect(video.locator("track")).toHaveAttribute("src", "/media/infinia/techx-2024-highlights.vtt");
    await page.getByText("Read the visual description", { exact: true }).click();
    await expect(page.getByText(/The film opens on expo tables/)).toBeVisible();
    await video.evaluate(element => (element as HTMLVideoElement).play());
    await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
    await video.evaluate(element => (element as HTMLVideoElement).pause());
    const range = await request.get("/media/infinia/techx-2024-highlights.mp4", { headers: { Range: "bytes=0-99" } });
    expect(range.status()).toBe(206);
    await page.goto("/infinia/2025");
    await expect(page.locator("video")).toHaveCount(0);
  });

  for (const width of [320, 390, 768, 1440]) {
    test(`keeps Infinia and Altair readable at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const path of ["/infinia", "/infinia/2025", "/infinia/2024", "/flagships/altair", "/flagships/altair/2022", "/flagships/altair/2023"]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        // Responsive layouts also include collapsed images; decode all assets,
        // not just the visible ones. Avoid stale nth() locators during hydration.
        await page.locator("main img").evaluateAll(async nodes => {
          await Promise.all(nodes.map(async element => {
            const image = element as HTMLImageElement;
            image.loading = "eager";
            await image.decode();
            if (!image.naturalWidth) throw Error(image.src);
          }));
        });
        const heights = await page.locator("main a:visible, main button:visible, main summary:visible").evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
        expect(heights.every(height => height >= 44), `${path}: ${  await page.locator("main a:visible, main button:visible, main summary:visible").evaluateAll(nodes=>nodes.filter(n=>n.getBoundingClientRect().height<44).map(n=>n.outerHTML.slice(0,88)).join(","))}`).toBe(true);
      }
    });
  }

  test("shows the custom Infinia wordmark in shared navigation with reduced-motion support", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/infinia/2025");
    const link = page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Infinia", exact: true });
    await expect(link).toHaveAttribute("href", "/infinia");
    await expect(link).toHaveAttribute("aria-current", "page");
    // Hydration may replace the SSR navbar between locator resolution and evaluation.
    // Poll the live node so a detached SSR span cannot produce an empty style.
    await expect.poll(() => link.getByText("INFINIA", { exact: true }).evaluate(element => getComputedStyle(element).animationName)).toBe("none");
    await page.goto("/");
    const shared = page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Infinia", exact: true });
    await expect.poll(() => shared.locator('span[aria-hidden="true"][style*="lettering.svg"]').evaluate(element => getComputedStyle(element).maskImage)).toContain("/media/infinia/lettering.svg");
    await expect(page.getByRole("link", { name: "FLAGSHIPS", exact: true })).toHaveCount(0);
  });

  test("keeps mobile More navigation and focus behavior on the new edition routes", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/infinia/2024");
    await page.getByRole("button", { name: "Open more navigation" }).click();
    const sheet = page.getByRole("dialog", { name: "Site navigation" });
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Open more navigation" })).toBeFocused();
    const infinia = page.getByRole("link", { name: "Infinia", exact: true }).first();
    await expect(infinia).toHaveAttribute("aria-current", "page");
    await infinia.click();
    await expect(page).toHaveURL(/\/infinia$/);
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText("Two identities. A shared spirit.", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Explore all events", exact: true })).toHaveCount(0);
  });
});

test("homepage shows only the illustrated festival link across registration and account states", async ({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  const site = page.getByRole("link", {name:"Explore INFINIA 3.0", exact:true});
  for (const action of [
    {label:"Register for INFINIA", href:"/register/synthetic"},
    {label:"Complete payment", href:"/my-infinia"},
    {label:"Show my ticket", href:"/my-infinia"},
    {label:"Explore INFINIA 3.0", href:"/infinia"},
  ]) {
    await page.route("**/api/session?festival=3", route=>route.fulfill({json:{owner:"unauthenticated",action,mode:"registration"}}),{times:1});
    await page.goto("/");
    await expect(site).toHaveAttribute("href","/infinia");
    await expect(site.locator(".festival-home-logo")).toBeVisible();
    await expect(page.locator(".festival-home-links a")).toHaveCount(1);
    for(const [width,height] of [[320,568],[390,844],[430,932],[568,320],[844,390],[768,1024],[1440,960]] as const){
      await page.setViewportSize({width,height});
      await expect(site).toBeInViewport({ratio:1});
    }
  }
  await expect(site).toHaveCSS('background-color','rgb(87, 49, 166)');
  await expect(site).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(site).toHaveCSS('min-height','48px');
  await expect(site.locator('svg')).toHaveCount(0);
  await site.hover();
  await expect(site).toHaveCSS('background-color','rgb(65, 33, 126)');
  await site.click();
  await expect(page).toHaveURL(/\/infinia$/);
  await expect(page.locator('#start .go')).toHaveText("Explore the fest");
  await expect(page.getByText('Festival updates',{exact:true})).toHaveCount(0);
  await expect(page.locator('#festival-news')).toHaveCount(0);
});

test("Flight Plan cycles the exact stage palettes and keeps workshop saves separate from seats", async ({page}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/infinia#live");
  await expect(page.locator(".infinia3.enhanced")).toBeAttached();
  const colours = () => page.locator("#show").evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext("2d")!;
    return ([[141, 28], [140, 27], [113, 92]] as const).map(([x, y]) =>
      Array.from(context.getImageData(x,y,1,1).data.slice(0,3)).map(v=>v.toString(16).padStart(2,"0")).join(""));
  });
  const violet = ["a370fd", "6c33c8", "f8deff"];
  await expect.poll(colours).toEqual(violet);
  for (const expected of [["f297cf", "984bcd", "ffcf9f"], ["a6f7ed", "614bdf", "edf8ff"], violet]) {
    await page.locator("#lights").click();
    await expect.poll(colours).toEqual(expected);
  }
  await expect(page.locator("#announce")).toHaveText("Artist and speaker lineups coming soon.");
  await expect(page.locator("#live .switch")).toHaveCount(0);
  await expect(page.locator("#fly")).toBeHidden();
  await expect(page.locator("#headline")).toHaveText("Turn it up.");
  await expect(page.locator("#workshop")).not.toContainText(/prompt|warm-up|folder/i);
  await expect(page.locator("#saveLab")).toHaveAttribute("aria-pressed", "false");
  await page.locator("#saveLab").click();
  await expect(page.locator("#workshopNote")).toHaveText(/No seat reserved/);
  await page.locator("#days .switch button").last().click();
  await expect(page.locator('.keep[data-id="lab"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".infinia3")).not.toContainText(/proposed|provisional|tentative|10 AM – 1 PM/i);
});

test("Pip arcs across the valley and lands over the paths without a reverse-scroll trail", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/infinia#start");
  await expect(page.locator(".infinia3.enhanced")).toBeAttached();
  const scroll = (fraction:number) => page.evaluate(v => scrollTo({top:document.querySelector<HTMLElement>("#start")!.offsetHeight * v, behavior:"instant"}),fraction);
  const angle = () => page.locator("#fly").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).b);
  await scroll(0.49);
  await expect.poll(angle).toBeGreaterThan(0.23);
  await scroll(1);
  await expect.poll(angle).toBeCloseTo(0);
  const gap = await page.evaluate(()=>document.querySelector("#paths")!.getBoundingClientRect().top-document.querySelector("#fly")!.getBoundingClientRect().bottom);
  expect(gap).toBeCloseTo(10,0);
  await scroll(0);
  await expect(page.locator("#fly")).toBeHidden();
});


test("the registration invitation offers a real archive and contact, not checkout", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/infinia#end");
  await expect(page.locator(".infinia3.enhanced")).toBeAttached();
  await expect(page.locator(".coordinates")).toContainText(/16–17 Jan 2027/i);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /tech fest in Kodakara/i);
  await expect(page.locator("#end")).toBeInViewport();
  const invitation = page.locator("#registration");
  await expect(invitation).toContainText("Registration coming soon");
  await expect(invitation.locator("input, button, form")).toHaveCount(0);
  await expect(invitation.getByRole("link", { name: /Contact organisers/ })).toHaveAttribute("href", "mailto:ieee@sahrdaya.ac.in");
  await invitation.getByRole("link", { name: /Explore INFINIA 2.0/ }).click();
  await expect(page).toHaveURL(/infinia\/2025$/);
});
