/* FrameBlox V2 — Procedural Detailed Texture & Painted Outfit Library
 * Generates crisp canvas textures (cobblestone + bump, half-timber plaster,
 * weathered concrete ribs, glass dome hex grid, clay roof tiles, skyscraper
 * sunset windows, reflective water ripples, sky gradient domes, painted Roblox
 * outfits, detailed expressive faces, and framed memorial portraits).
 */
(function () {
  "use strict";

  function seededHash(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return { canvas: c, ctx: c.getContext("2d") };
  }

  function finishTex(canvas, rx, ry) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx || 1, ry || 1);
    return tex;
  }

  function makeCobblestoneTexture(rx, ry, isBump) {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = isBump ? "#181818" : "#2f2c36";
    ctx.fillRect(0, 0, 256, 256);

    const rows = 8;
    const rh = 256 / rows;
    for (let r = 0; r < rows; r++) {
      const cols = 5;
      const cw = 256 / cols;
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off + 3;
        const y = r * rh + 3;
        const w = cw - 6;
        const h = rh - 6;
        const hVal = seededHash(r * 19.3 + c * 7.1);
        if (isBump) {
          const v = Math.floor(170 + hVal * 70);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
        } else {
          const base = Math.floor(105 + hVal * 38);
          const blue = Math.floor(base + 12);
          ctx.fillStyle = `rgb(${base},${base + 2},${blue})`;
        }
        // Rounded chunky stone
        const rad = 7;
        ctx.beginPath();
        ctx.moveTo(x + rad, y);
        ctx.lineTo(x + w - rad, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
        ctx.lineTo(x + w, y + h - rad);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
        ctx.lineTo(x + rad, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
        ctx.lineTo(x, y + rad);
        ctx.quadraticCurveTo(x, y, x + rad, y);
        ctx.closePath();
        ctx.fill();

        if (!isBump) {
          ctx.strokeStyle = "rgba(255,255,255,0.12)";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }
    return finishTex(canvas, rx || 4, ry || 10);
  }

  function makeConcreteRibTexture(rx, ry, cracked) {
    const { canvas, ctx } = makeCanvas(512, 512);
    ctx.fillStyle = "#8a95a3";
    ctx.fillRect(0, 0, 512, 512);

    // Subtle vertical weathering streaks
    for (let i = 0; i < 90; i++) {
      const sx = seededHash(i * 4.3) * 512;
      const sw = 4 + seededHash(i * 2.1) * 16;
      const dark = seededHash(i * 8.7) > 0.5;
      ctx.fillStyle = dark ? "rgba(40,48,58,0.14)" : "rgba(220,232,245,0.10)";
      ctx.fillRect(sx, 0, sw, 512);
    }

    // Panel grid seams + buttress shadows
    for (let x = 0; x < 512; x += 64) {
      ctx.fillStyle = "rgba(35,44,56,0.34)";
      ctx.fillRect(x, 0, 6, 512);
      ctx.fillStyle = "rgba(235,244,255,0.22)";
      ctx.fillRect(x + 6, 0, 4, 512);
    }
    for (let y = 0; y < 512; y += 128) {
      ctx.fillStyle = "rgba(30,38,48,0.38)";
      ctx.fillRect(0, y, 512, 7);
      ctx.fillStyle = "rgba(225,235,248,0.18)";
      ctx.fillRect(0, y + 7, 512, 4);
    }

    if (cracked) {
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(256, 0);
      ctx.lineTo(222, 130);
      ctx.lineTo(286, 260);
      ctx.lineTo(212, 390);
      ctx.lineTo(270, 512);
      ctx.stroke();
      // Branch cracks
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(222, 130); ctx.lineTo(118, 198);
      ctx.moveTo(286, 260); ctx.lineTo(412, 310);
      ctx.moveTo(212, 390); ctx.lineTo(96, 448);
      ctx.stroke();
    }
    return finishTex(canvas, rx || 8, ry || 3);
  }

  function makeGlassDomeTexture(rx, ry, cracked) {
    const { canvas, ctx } = makeCanvas(512, 512);
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, "rgba(186,230,253,0.42)");
    grad.addColorStop(0.5, "rgba(125,211,252,0.22)");
    grad.addColorStop(1, "rgba(148,163,184,0.48)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Bold steel geodesic frame ribs
    ctx.strokeStyle = "rgba(51,65,85,0.88)";
    ctx.lineWidth = 12;
    for (let x = 0; x <= 512; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    for (let y = 0; y <= 512; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(71,85,105,0.58)";
    for (let i = -512; i < 1024; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0); ctx.lineTo(i + 512, 512);
      ctx.moveTo(i + 512, 0); ctx.lineTo(i, 512);
      ctx.stroke();
    }
    // Specular sky highlight bars
    ctx.fillStyle = "rgba(255,255,255,0.24)";
    for (let x = 18; x < 512; x += 128) {
      ctx.fillRect(x, 0, 14, 512);
    }

    if (cracked) {
      ctx.strokeStyle = "#e0f2fe";
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(256, 256); ctx.lineTo(68, 72);
      ctx.moveTo(256, 256); ctx.lineTo(448, 86);
      ctx.moveTo(256, 256); ctx.lineTo(94, 438);
      ctx.moveTo(256, 256); ctx.lineTo(426, 420);
      ctx.moveTo(256, 256); ctx.lineTo(256, 12);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    return finishTex(canvas, rx || 10, ry || 3);
  }

  function makeTimberWallTexture(plasterHex, beamHex, nightLit) {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = plasterHex || "#f1eadc";
    ctx.fillRect(0, 0, 256, 256);

    // Warm dark oak timber frame
    ctx.fillStyle = beamHex || "#4b3222";
    ctx.fillRect(0, 0, 256, 18);
    ctx.fillRect(0, 122, 256, 16);
    ctx.fillRect(0, 238, 256, 18);
    ctx.fillRect(0, 0, 16, 256);
    ctx.fillRect(120, 0, 16, 256);
    ctx.fillRect(240, 0, 16, 256);

    // Diagonal cross-braces on upper half
    ctx.strokeStyle = beamHex || "#4b3222";
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(16, 122); ctx.lineTo(120, 18);
    ctx.moveTo(240, 122); ctx.lineTo(136, 18);
    ctx.stroke();

    // Framed paned windows
    for (const wx of [34, 152]) {
      ctx.fillStyle = "#2b1d14";
      ctx.fillRect(wx - 4, 42, 70, 62);
      ctx.fillStyle = nightLit ? "#ffd980" : "#8bd4ff";
      ctx.fillRect(wx + 2, 48, 58, 50);
      ctx.fillStyle = "#2b1d14";
      ctx.fillRect(wx + 29, 48, 4, 50);
      ctx.fillRect(wx + 2, 71, 58, 4);
      // Little flower box under window
      ctx.fillStyle = "#5e3c25";
      ctx.fillRect(wx - 4, 102, 70, 12);
      ctx.fillStyle = "#22c55e";
      ctx.fillRect(wx, 96, 62, 8);
      ctx.fillStyle = "#f43f5e";
      ctx.fillRect(wx + 10, 94, 8, 8);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(wx + 32, 94, 8, 8);
      ctx.fillStyle = "#ec4899";
      ctx.fillRect(wx + 48, 94, 8, 8);
    }
    return finishTex(canvas, 1, 1);
  }

  function makeRoofTileTexture(baseHex, darkHex) {
    const { canvas, ctx } = makeCanvas(128, 128);
    ctx.fillStyle = baseHex || "#a63d2d";
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = darkHex || "rgba(0,0,0,0.34)";
    ctx.lineWidth = 3;
    for (let y = 0; y < 128; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
      const off = (y / 16) % 2 === 0 ? 0 : 16;
      for (let x = off; x < 128; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.stroke();
      }
    }
    return finishTex(canvas, 2, 2);
  }

  function makeBrickTexture(rx, ry) {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = "#6e6560";
    ctx.fillRect(0, 0, 256, 256);
    const bh = 24;
    const bw = 56;
    for (let r = 0; r < 12; r++) {
      const off = (r % 2) * (bw * 0.5);
      for (let c = -1; c < 6; c++) {
        const hv = seededHash(r * 13.7 + c * 5.3);
        const rr = Math.floor(132 + hv * 28);
        const gg = Math.floor(108 + hv * 22);
        const bb = Math.floor(102 + hv * 20);
        ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
        ctx.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
    return finishTex(canvas, rx || 3, ry || 2);
  }

  function makeAwningTexture(colA, colB) {
    const { canvas, ctx } = makeCanvas(128, 128);
    for (let x = 0; x < 128; x += 32) {
      ctx.fillStyle = (x / 32) % 2 === 0 ? colA : colB;
      ctx.fillRect(x, 0, 32, 128);
    }
    return finishTex(canvas, 2, 1);
  }

  function makeSkyscraperWindowTexture(baseHex, litHex, seed) {
    const { canvas, ctx } = makeCanvas(256, 512);
    ctx.fillStyle = baseHex || "#334155";
    ctx.fillRect(0, 0, 256, 512);
    for (let y = 12; y < 500; y += 22) {
      for (let x = 10; x < 246; x += 26) {
        const hv = seededHash(x * 1.7 + y * 3.3 + (seed || 0) * 11.1);
        if (hv > 0.62) {
          ctx.fillStyle = litHex || "#ffe59c";
        } else if (hv > 0.25) {
          ctx.fillStyle = "#5b7899";
        } else {
          ctx.fillStyle = "#1e293b";
        }
        ctx.fillRect(x, y, 18, 14);
      }
    }
    return finishTex(canvas, 1, 1);
  }

  function makeWaterTexture(rx, ry) {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = "#1b6fa8";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 60; i++) {
      const x = seededHash(i * 5.1) * 256;
      const y = seededHash(i * 9.3) * 256;
      const w = 24 + seededHash(i * 3.7) * 44;
      ctx.fillStyle = i % 2 === 0 ? "rgba(186,230,253,0.22)" : "rgba(253,224,71,0.12)";
      ctx.fillRect(x, y, w, 4);
    }
    return finishTex(canvas, rx || 14, ry || 14);
  }

  function makeClothingTexture(style, primaryHex, accentHex, secondaryHex) {
    const { canvas, ctx } = makeCanvas(256, 256);
    const base = primaryHex || "#2e7d32";
    const acc = accentHex || "#f8fafc";
    const sec = secondaryHex || "#1e293b";
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);

    if (style === "jacket_zip") {
      // Open zippered field jacket with crisp white tee, seams & chest pockets!
      ctx.fillStyle = acc;
      ctx.fillRect(88, 0, 80, 256);
      // Zipper metal teeth
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(84, 0, 7, 256);
      ctx.fillRect(165, 0, 7, 256);
      // Pocket flaps + buttons
      ctx.fillStyle = "rgba(0,0,0,0.20)";
      ctx.fillRect(20, 78, 52, 48);
      ctx.fillRect(184, 78, 52, 48);
      ctx.fillStyle = base;
      ctx.fillRect(20, 72, 52, 18);
      ctx.fillRect(184, 72, 52, 18);
      ctx.fillStyle = "#fde68a";
      ctx.beginPath(); ctx.arc(46, 82, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(210, 82, 4, 0, Math.PI * 2); ctx.fill();
      // Subtle jacket hem belt
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.fillRect(0, 232, 256, 24);
    } else if (style === "suit_chain") {
      // Crisp navy suit, white shirt, red tie, gleaming gold chain medallion!
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(86, 0); ctx.lineTo(170, 0); ctx.lineTo(128, 138); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#b91c1c";
      ctx.beginPath();
      ctx.moveTo(118, 0); ctx.lineTo(138, 0); ctx.lineTo(142, 108); ctx.lineTo(128, 132); ctx.lineTo(114, 108);
      ctx.closePath();
      ctx.fill();
      // Lapels
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(82, 0); ctx.lineTo(126, 138);
      ctx.moveTo(174, 0); ctx.lineTo(130, 138);
      ctx.stroke();
      // Gold chain & emerald/ruby medallion
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(128, 22, 74, 0.25, Math.PI - 0.25);
      ctx.stroke();
      ctx.fillStyle = "#facc15";
      ctx.beginPath(); ctx.arc(128, 102, 28, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = accentHex || "#dc2626";
      ctx.beginPath(); ctx.arc(128, 102, 16, 0, Math.PI * 2); ctx.fill();
    } else if (style === "life_vest") {
      // Bright orange rescue vest with reflective silver strips & black buckles!
      ctx.fillStyle = sec;
      ctx.fillRect(92, 0, 72, 256);
      ctx.fillStyle = "#ea580c";
      ctx.fillRect(10, 0, 84, 256);
      ctx.fillRect(162, 0, 84, 256);
      // Reflective strips
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(16, 86, 72, 18);
      ctx.fillRect(168, 86, 72, 18);
      // Buckle straps
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(72, 148, 112, 18);
      ctx.fillRect(72, 198, 112, 18);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(114, 146, 28, 22);
      ctx.fillRect(114, 196, 28, 22);
    } else if (style === "hoodie") {
      // Cozy hoodie with drawstrings & front pouch
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      ctx.fillRect(42, 168, 172, 68);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(102, 0, 10, 68);
      ctx.fillRect(144, 0, 10, 68);
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.fillRect(0, 232, 256, 24);
    } else {
      // Villager coat / tunic with belt & collar trim
      ctx.fillStyle = acc;
      ctx.fillRect(0, 0, 256, 26);
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(0, 162, 256, 22);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(114, 158, 28, 30);
    }

    const tex = new THREE.CanvasTexture(canvas);
    return tex;
  }

  function makeDetailedFaceTexture(skinHex, expression, opts) {
    const o = opts || {};
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = skinHex || "#f2cba5";
    ctx.fillRect(0, 0, 256, 256);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Soft rosy cheeks
    ctx.fillStyle = "rgba(244,114,142,0.18)";
    ctx.beginPath(); ctx.ellipse(54, 148, 20, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(202, 148, 20, 11, 0, 0, Math.PI * 2); ctx.fill();

    if (expression === "shocked" || expression === "scared") {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.ellipse(86, 108, 22, 26, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(170, 108, 22, 26, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#111827";
      ctx.beginPath(); ctx.arc(86, 110, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(170, 110, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(58, 66); ctx.lineTo(106, 56); ctx.moveTo(198, 66); ctx.lineTo(150, 56); ctx.stroke();
      ctx.fillStyle = "#1b0b0e";
      ctx.beginPath(); ctx.ellipse(128, 180, 18, 24, 0, 0, Math.PI * 2); ctx.fill();
      if (expression === "scared") {
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.moveTo(216, 58); ctx.quadraticCurveTo(232, 82, 216, 96); ctx.quadraticCurveTo(200, 82, 216, 58);
        ctx.fill();
      }
    } else if (expression === "determined" || expression === "angry_brows") {
      ctx.fillStyle = "#111827";
      ctx.beginPath(); ctx.ellipse(88, 112, 13, 18, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(168, 112, 13, 18, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(84, 105, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(164, 105, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(58, 76); ctx.lineTo(112, 94); ctx.moveTo(198, 76); ctx.lineTo(144, 94); ctx.stroke();
      if (expression === "angry_brows") {
        ctx.fillStyle = "#1f2937";
        ctx.fillRect(92, 170, 72, 24);
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(98, 174, 60, 8);
      } else {
        ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(96, 178); ctx.lineTo(160, 174); ctx.stroke();
      }
    } else if (expression === "curious" || expression === "surprised_o") {
      ctx.fillStyle = "#111827";
      ctx.beginPath(); ctx.ellipse(88, 106, 12, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(168, 106, 12, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(84, 100, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(164, 100, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#111827";
      ctx.beginPath(); ctx.ellipse(128, 172, 10, 12, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = "#111827";
      ctx.beginPath(); ctx.ellipse(88, 108, 12, 18, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(168, 108, 12, 18, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(84, 101, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(164, 101, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(128, 148, 34, 0.25, Math.PI - 0.25); ctx.stroke();
    }

    if (o.mustache) {
      ctx.fillStyle = o.mustacheColor || "#2c1b12";
      ctx.beginPath();
      ctx.moveTo(128, 148);
      ctx.quadraticCurveTo(96, 134, 72, 158);
      ctx.quadraticCurveTo(100, 166, 128, 156);
      ctx.quadraticCurveTo(156, 166, 184, 158);
      ctx.quadraticCurveTo(160, 134, 128, 148);
      ctx.fill();
    }
    return new THREE.CanvasTexture(canvas);
  }

  function makePortraitTexture(skinHex, shirtHex, hairHex, mustache) {
    const { canvas, ctx } = makeCanvas(192, 240);
    ctx.fillStyle = "#2d2a3d";
    ctx.fillRect(0, 0, 192, 240);
    ctx.strokeStyle = "#854d0e";
    ctx.lineWidth = 18;
    ctx.strokeRect(9, 9, 174, 222);
    // Shoulders
    ctx.fillStyle = shirtHex || "#334155";
    ctx.fillRect(36, 148, 120, 74);
    // Head
    ctx.fillStyle = skinHex || "#ecc39b";
    ctx.fillRect(58, 66, 76, 80);
    // Hair
    ctx.fillStyle = hairHex || "#27272a";
    ctx.fillRect(52, 48, 88, 34);
    // Eyes
    ctx.fillStyle = "#111";
    ctx.beginPath(); ctx.arc(82, 104, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(110, 104, 6, 0, Math.PI * 2); ctx.fill();
    if (mustache) {
      ctx.fillStyle = hairHex || "#27272a";
      ctx.fillRect(78, 122, 36, 10);
    } else {
      ctx.strokeStyle = "#111"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(96, 118, 16, 0.2, Math.PI - 0.2); ctx.stroke();
    }
    return new THREE.CanvasTexture(canvas);
  }

  function makeSkyDome(topHex, midHex, botHex) {
    const { canvas, ctx } = makeCanvas(16, 256);
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.0, topHex);
    g.addColorStop(0.52, midHex);
    g.addColorStop(1.0, botHex);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 256);
    const tex = new THREE.CanvasTexture(canvas);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(175, 24, 16),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
    );
    return dome;
  }

  window.FBTextures = {
    seededHash,
    makeCobblestoneTexture,
    makeConcreteRibTexture,
    makeGlassDomeTexture,
    makeTimberWallTexture,
    makeRoofTileTexture,
    makeBrickTexture,
    makeAwningTexture,
    makeSkyscraperWindowTexture,
    makeWaterTexture,
    makeClothingTexture,
    makeDetailedFaceTexture,
    makePortraitTexture,
    makeSkyDome,
  };
})();
