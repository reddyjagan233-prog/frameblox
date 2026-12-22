/* Procedural 3D blocky Roblox-inspired scene renderer for 9:16 Reels.
 * Upgraded with:
 *   - Multi-scene cuts (lazy cached worlds per theme)
 *   - 5 rich themes: scary_hallway, obby_neon, brookhaven_street, school_classroom, lava_tower
 *   - Multiple actors/friends with projected 3D nametags & pop-up speech bubbles
 *   - Classic top-left Roblox chat feed & fake Roblox error/system modal dialogs
 *   - Optional horror flashlight cone on player
 *
 * Deterministic API:
 *   window.initStory(config)
 *   window.renderAt(tSeconds)
 */
(function () {
  "use strict";

  const state = {
    initialized: false,
    width: 1080,
    height: 1920,
    duration: 20,
    defaultTheme: "scary_hallway",
    activeTheme: "",
    segments: [],
    renderer: null,
    camera: null,
    scenes: {},
    worlds: {},
    player: null,
    npc: null,
    friends: {},
    actorsById: {},
    faceCache: {},
    lastFaces: {},
    lastSceneIndex: -1,
    badgeEl: null,
    flashEl: null,
    cutFadeEl: null,
    uiWorldEl: null,
    chatEl: null,
    dialogEl: null,
    dlgTitleEl: null,
    dlgMsgEl: null,
    dlgBtnEl: null,
    progressEl: null,
    showChatBox: true,
    showNametags: true,
    autoCuts: true,
    animSpeed: 1.0,
    flashlight: null,
    flashlightTarget: null,
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function hash(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function makeStudTexture(baseHex, accentHex, repeatX, repeatY, alphaGrid) {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = alphaGrid || "rgba(0,0,0,0.16)";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);

    for (const [cx, cy] of [[32, 32], [96, 32], [32, 96], [96, 96]]) {
      ctx.beginPath();
      ctx.arc(cx + 2, cy + 3, 17, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, 17, 0, Math.PI * 2);
      ctx.fillStyle = accentHex || baseHex;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx - 4, cy - 4, 7, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.20)";
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    return tex;
  }

  function makeCheckeredTexture(hexA, hexB, repeatX, repeatY) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = hexA;
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillRect(64, 64, 64, 64);
    ctx.fillStyle = hexB;
    ctx.fillRect(64, 0, 64, 64);
    ctx.fillRect(0, 64, 64, 64);
    ctx.strokeStyle = "rgba(0,0,0,0.22)";
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 64, 64);
    ctx.strokeRect(64, 0, 64, 64);
    ctx.strokeRect(0, 64, 64, 64);
    ctx.strokeRect(64, 64, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    return tex;
  }

  function makeChalkboardTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#1d382a";
    ctx.fillRect(0, 0, 512, 256);
    // Subtle chalk dust
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    for (let i = 0; i < 40; i++) {
      ctx.fillRect(hash(i * 2.1) * 512, hash(i * 5.7) * 256, 36, 10);
    }
    ctx.fillStyle = "rgba(245,248,245,0.88)";
    ctx.font = "bold 38px Comic Sans MS, Arial, sans-serif";
    ctx.fillText("DON'T LOOK BACK", 68, 92);
    ctx.fillStyle = "rgba(255,95,105,0.9)";
    ctx.font = "bold 46px Comic Sans MS, Arial, sans-serif";
    ctx.fillText("SERVER #404", 98, 168);
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(64, 192);
    ctx.lineTo(448, 190);
    ctx.stroke();
    return new THREE.CanvasTexture(canvas);
  }

  function makeFaceTexture(skinHex, expression) {
    const key = skinHex + "::" + expression;
    if (state.faceCache[key]) return state.faceCache[key];

    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = skinHex;
    ctx.fillRect(0, 0, size, size);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (expression === "shadow") {
      ctx.fillStyle = "#08080c";
      ctx.fillRect(0, 0, size, size);
      ctx.shadowColor = "#ff2030";
      ctx.shadowBlur = 24;
      ctx.fillStyle = "#ff2a3c";
      ctx.beginPath();
      ctx.ellipse(84, 112, 22, 13, 0.15, 0, Math.PI * 2);
      ctx.ellipse(172, 112, 22, 13, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(84, 112, 5, 0, Math.PI * 2);
      ctx.arc(172, 112, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ff2a3c";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(68, 176);
      ctx.lineTo(96, 190);
      ctx.lineTo(128, 172);
      ctx.lineTo(160, 190);
      ctx.lineTo(188, 174);
      ctx.stroke();
    } else if (expression === "shocked" || expression === "scared") {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(84, 108, 25, 30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(172, 108, 25, 30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#111";
      ctx.beginPath();
      ctx.arc(84, 112, 8, 0, Math.PI * 2);
      ctx.arc(172, 112, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(56, 66);
      ctx.lineTo(104, 52);
      ctx.moveTo(200, 66);
      ctx.lineTo(152, 52);
      ctx.stroke();
      ctx.fillStyle = "#1b0b0e";
      ctx.beginPath();
      ctx.ellipse(128, 182, 26, expression === "scared" ? 32 : 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (expression === "scared") {
        ctx.fillStyle = "#56d4ff";
        ctx.beginPath();
        ctx.moveTo(222, 66);
        ctx.quadraticCurveTo(238, 92, 222, 106);
        ctx.quadraticCurveTo(206, 92, 222, 66);
        ctx.fill();
      }
    } else if (expression === "angry") {
      ctx.fillStyle = "#111";
      ctx.beginPath();
      ctx.ellipse(86, 116, 14, 18, 0, 0, Math.PI * 2);
      ctx.ellipse(170, 116, 14, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(54, 78); ctx.lineTo(112, 102);
      ctx.moveTo(202, 78); ctx.lineTo(144, 102);
      ctx.stroke();
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(128, 198, 42, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else if (expression === "dead") {
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(64, 90); ctx.lineTo(104, 130);
      ctx.moveTo(104, 90); ctx.lineTo(64, 130);
      ctx.moveTo(152, 90); ctx.lineTo(192, 130);
      ctx.moveTo(192, 90); ctx.lineTo(152, 130);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(86, 186); ctx.lineTo(170, 174);
      ctx.stroke();
    } else if (expression === "happy_arcs") {
      // Cute ^ ^ anime/Roblox happy smiling eyes
      ctx.strokeStyle = "#181820";
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.arc(82, 118, 22, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(174, 118, 22, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,110,130,0.45)";
      ctx.beginPath();
      ctx.ellipse(54, 146, 18, 10, 0, 0, Math.PI * 2);
      ctx.ellipse(202, 146, 18, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#181820";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(128, 152, 42, 0.20, Math.PI - 0.20);
      ctx.stroke();
    } else if (expression === "angry_brows") {
      // Classic comedic angry furrowed brows + flat frown
      ctx.fillStyle = "#181820";
      ctx.beginPath();
      ctx.arc(86, 120, 12, 0, Math.PI * 2);
      ctx.arc(170, 120, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#181820";
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(52, 82); ctx.lineTo(114, 108);
      ctx.moveTo(204, 82); ctx.lineTo(142, 108);
      ctx.stroke();
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(86, 184); ctx.lineTo(170, 184);
      ctx.stroke();
    } else if (expression === "smug") {
      ctx.fillStyle = "#111";
      ctx.beginPath();
      ctx.ellipse(86, 112, 12, 15, 0, 0, Math.PI * 2);
      ctx.ellipse(170, 112, 12, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(64, 86); ctx.lineTo(108, 92);
      ctx.moveTo(148, 86); ctx.lineTo(194, 72);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(92, 176);
      ctx.quadraticCurveTo(144, 196, 180, 160);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#111";
      ctx.beginPath();
      ctx.ellipse(86, 108, 13, 21, 0, 0, Math.PI * 2);
      ctx.ellipse(170, 108, 13, 21, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(82, 100, 4.5, 0, Math.PI * 2);
      ctx.arc(166, 100, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 10;
      ctx.beginPath();
      if (expression === "neutral") {
        ctx.moveTo(92, 174);
        ctx.lineTo(164, 174);
      } else {
        ctx.arc(128, 148, 48, 0.25, Math.PI - 0.25);
      }
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    state.faceCache[key] = tex;
    return tex;
  }

  function createBlockyAvatar(opts) {
    const o = Object.assign(
      {
        id: "player",
        name: "NoobKing99",
        skin: "#f6c945",
        shirt: "#1f88ff",
        pants: "#22b14c",
        hair: "#3c2618",
        cap: null,
        face: "happy",
        isShadow: false,
        scale: 1.0,
      },
      opts || {}
    );

    const root = new THREE.Group();
    root.scale.setScalar(o.scale);

    const matSkin = new THREE.MeshStandardMaterial({
      color: o.skin,
      roughness: o.isShadow ? 0.9 : 0.45,
      metalness: o.isShadow ? 0.1 : 0.05,
    });
    const matShirt = new THREE.MeshStandardMaterial({
      color: o.outfit ? "#ffffff" : o.shirt,
      map: (o.outfit && window.FBTextures)
        ? window.FBTextures.makeClothingTexture(o.outfit, o.shirt, o.outfit_accent, o.outfit_secondary)
        : null,
      roughness: 0.55,
      metalness: 0.05,
    });
    const matSleeve = new THREE.MeshStandardMaterial({
      color: o.outfit === "suit_chain" ? o.shirt : (o.sleeve || o.shirt),
      roughness: 0.55,
      metalness: 0.05,
    });
    const matPants = new THREE.MeshStandardMaterial({
      color: o.pants,
      roughness: 0.65,
      metalness: 0.04,
    });

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.52, 2.0, 0);
    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.96, 2.0, 0.98), matPants);
    leftLeg.position.set(0, -1.0, 0);
    leftLeg.castShadow = true;
    leftLegPivot.add(leftLeg);
    root.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.52, 2.0, 0);
    const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.96, 2.0, 0.98), matPants);
    rightLeg.position.set(0, -1.0, 0);
    rightLeg.castShadow = true;
    rightLegPivot.add(rightLeg);
    root.add(rightLegPivot);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.0, 1.0), matShirt);
    torso.position.set(0, 3.0, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    root.add(torso);

    // Shirt stripe attached directly to torso (only for classic un-textured outfits)
    if (!o.isShadow && !o.outfit) {
      const collar = new THREE.Mesh(
        new THREE.BoxGeometry(2.04, 0.28, 1.04),
        new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.6 })
      );
      collar.position.set(0, 0.55, 0);
      torso.add(collar);
    }

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-1.52, 3.75, 0);
    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.96, 2.0, 0.98), matSleeve);
    leftArm.position.set(0, -0.78, 0);
    leftArm.castShadow = true;
    leftArmPivot.add(leftArm);
    const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.45, 0.96), matSkin);
    leftHand.position.set(0, -1.62, 0);
    leftArmPivot.add(leftHand);
    root.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(1.52, 3.75, 0);
    const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.96, 2.0, 0.98), matSleeve);
    rightArm.position.set(0, -0.78, 0);
    rightArm.castShadow = true;
    rightArmPivot.add(rightArm);
    const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.45, 0.96), matSkin);
    rightHand.position.set(0, -1.62, 0);
    rightArmPivot.add(rightHand);
    root.add(rightArmPivot);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 4.05, 0);
    const faceTexInit = (o.detailedFace && window.FBTextures && !o.isShadow)
      ? window.FBTextures.makeDetailedFaceTexture(o.skin, o.face, { mustache: o.mustache, mustacheColor: o.hair })
      : makeFaceTexture(o.skin, o.face);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTexInit,
      roughness: o.isShadow ? 0.5 : 0.4,
      emissive: o.isShadow ? new THREE.Color("#ff1a2a") : new THREE.Color("#000000"),
      emissiveIntensity: o.isShadow ? 0.45 : 0.0,
      emissiveMap: o.isShadow ? faceTexInit : null,
    });
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(1.36, 1.32, 1.32),
      [matSkin, matSkin, matSkin, matSkin, faceMat, matSkin]
    );
    head.position.set(0, 0.66, 0);
    head.castShadow = true;
    headPivot.add(head);

    if (o.hair && !o.isShadow) {
      const hairMat = new THREE.MeshStandardMaterial({ color: o.hair, roughness: 0.7 });
      const hairTop = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.42, 1.44), hairMat);
      hairTop.position.set(0, 1.28, -0.02);
      headPivot.add(hairTop);
      const hairBack = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.85, 0.34), hairMat);
      hairBack.position.set(0, 0.88, -0.58);
      headPivot.add(hairBack);
      if (o.hair_style === "spiky") {
        // Layered sculpted-feeling blocky spikes for hero silhouettes!
        for (const [sx, sy, sz, rot] of [
          [-0.45, 1.50, 0.36, 0.32],
          [0.0, 1.56, 0.40, 0.24],
          [0.45, 1.48, 0.34, 0.35],
          [-0.25, 1.52, -0.18, -0.22],
          [0.28, 1.52, -0.22, -0.25],
        ]) {
          const sp = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.44), hairMat);
          sp.position.set(sx, sy, sz);
          sp.rotation.set(rot, 0, sx * 0.2);
          headPivot.add(sp);
        }
      }
    }

    if (o.cap && !o.isShadow) {
      const capMat = new THREE.MeshStandardMaterial({ color: o.cap, roughness: 0.45 });
      const capDome = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.48, 1.52), capMat);
      capDome.position.set(0, 1.42, 0);
      headPivot.add(capDome);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.14, 0.82), capMat);
      visor.position.set(0, 1.22, 0.88);
      headPivot.add(visor);
    }

    if (o.headband && !o.isShadow) {
      const hbMat = new THREE.MeshStandardMaterial({ color: o.headband, roughness: 0.45 });
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.24, 1.44), hbMat);
      band.position.set(0, 1.12, 0);
      headPivot.add(band);
      // Iconic trailing side ribbon tails
      const tail1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.95), hbMat);
      tail1.position.set(-0.62, 1.02, -0.88);
      tail1.rotation.set(0.32, -0.38, 0);
      headPivot.add(tail1);
      const tail2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.78), hbMat);
      tail2.position.set(-0.34, 0.92, -0.86);
      tail2.rotation.set(0.55, -0.18, 0);
      headPivot.add(tail2);
    }

    if (o.bun && !o.isShadow) {
      const bunMat = new THREE.MeshStandardMaterial({ color: o.hair || "#d8dce6", roughness: 0.75 });
      const bunMesh = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 12), bunMat);
      bunMesh.position.set(0, 1.58, -0.35);
      headPivot.add(bunMesh);
    }

    // Small glowing smartphone held in right hand for film_phone action
    const phoneGroup = new THREE.Group();
    const phoneBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.82, 0.12),
      new THREE.MeshStandardMaterial({ color: "#111827", roughness: 0.3, metalness: 0.5 })
    );
    const phoneScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.66),
      new THREE.MeshBasicMaterial({ color: "#38bdf8", fog: false })
    );
    phoneScreen.position.z = 0.066;
    const recDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.06, 10),
      new THREE.MeshBasicMaterial({ color: "#ff2a3c", fog: false })
    );
    recDot.position.set(0.1, 0.22, 0.07);
    phoneGroup.add(phoneBody, phoneScreen, recDot);
    phoneGroup.position.set(0, -1.85, 0.45);
    phoneGroup.rotation.x = Math.PI * 0.45;
    phoneGroup.visible = false;
    rightArmPivot.add(phoneGroup);

    // Vintage brass/black walkie-talkie radio prop for hold_radio action
    const radioGroup = new THREE.Group();
    const rBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.96, 0.32),
      new THREE.MeshStandardMaterial({ color: "#1f2937", roughness: 0.45, metalness: 0.4 })
    );
    const rAnt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.06, 0.9, 6),
      new THREE.MeshStandardMaterial({ color: "#0f172a", metalness: 0.7 })
    );
    rAnt.position.set(0.16, 0.86, 0);
    const rLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.14, 0.08),
      new THREE.MeshBasicMaterial({ color: "#22c55e", fog: false })
    );
    rLed.position.set(-0.1, 0.34, 0.16);
    const rGrill = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.28, 0.06),
      new THREE.MeshStandardMaterial({ color: "#f59e0b", metalness: 0.5 })
    );
    rGrill.position.set(0, -0.06, 0.16);
    radioGroup.add(rBody, rAnt, rLed, rGrill);
    radioGroup.position.set(0, -1.85, 0.42);
    radioGroup.rotation.x = Math.PI * 0.45;
    radioGroup.visible = false;
    rightArmPivot.add(radioGroup);

    // Silver/Gold compass prop for The Zero Compass (twist_30s)
    const compassGroup = new THREE.Group();
    const cRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 0.14, 16),
      new THREE.MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.85, roughness: 0.22 })
    );
    cRim.rotation.x = Math.PI / 2;
    const cFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.38, 16),
      new THREE.MeshBasicMaterial({ color: "#f8fafc", fog: false })
    );
    cFace.position.z = 0.08;
    const cNeedle = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.34, 0.05),
      new THREE.MeshBasicMaterial({ color: "#dc2626", fog: false })
    );
    cNeedle.position.set(0, 0.10, 0.10);
    compassGroup.add(cRim, cFace, cNeedle);
    compassGroup.position.set(0, -1.85, 0.50);
    compassGroup.visible = false;
    rightArmPivot.add(compassGroup);

    // Wooden chef knife / paddle prop for Midnight Chop (comedy_drop)
    const knifeGroup = new THREE.Group();
    const kBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.56, 1.15),
      new THREE.MeshStandardMaterial({ color: "#e2e8f0", metalness: 0.85, roughness: 0.18 })
    );
    kBlade.position.set(0, 0, 0.65);
    const kHandle = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.28, 0.55),
      new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.7 })
    );
    knifeGroup.add(kBlade, kHandle);
    knifeGroup.position.set(0, -1.85, 0.35);
    knifeGroup.visible = false;
    rightArmPivot.add(knifeGroup);

    if (o.isShadow) {
      const eyeLight = new THREE.PointLight("#ff2233", 2.2, 11);
      eyeLight.position.set(0, 0.7, 1.1);
      headPivot.add(eyeLight);
    }

    root.add(headPivot);

    return {
      id: o.id,
      name: o.name,
      root,
      headPivot,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      torso,
      faceMat,
      phoneGroup,
      radioGroup,
      compassGroup,
      compassRim: cRim,
      compassNeedle: cNeedle,
      knifeGroup,
      detailedFace: Boolean(o.detailedFace),
      mustache: Boolean(o.mustache),
      hair: o.hair,
      skin: o.skin,
      isShadow: o.isShadow,
      scale: o.scale,
      setFace(expr) {
        const tex = (this.detailedFace && window.FBTextures && !this.isShadow)
          ? window.FBTextures.makeDetailedFaceTexture(this.skin, expr, { mustache: this.mustache, mustacheColor: this.hair })
          : makeFaceTexture(this.skin, this.isShadow ? "shadow" : expr);
        this.faceMat.map = tex;
        if (this.isShadow) this.faceMat.emissiveMap = tex;
        this.faceMat.needsUpdate = true;
      },
    };
  }

  function addAmbientParticles(scene, world, count, spreadX, spreadY, spreadZ, color, size, driftY) {
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const base = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = (hash(i * 3.1) - 0.5) * spreadX;
      const y = hash(i * 7.3) * spreadY;
      const z = (hash(i * 11.7) - 0.5) * spreadZ;
      pos[i * 3] = base[i * 3] = x;
      pos[i * 3 + 1] = base[i * 3 + 1] = y;
      pos[i * 3 + 2] = base[i * 3 + 2] = z;
    }
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.82 });
    const pts = new THREE.Points(geom, mat);
    scene.add(pts);
    world.particles = pts;
    world.particleBase = base;
    world.particleDriftY = driftY || 0.45;
  }

  function addBlockyTree(scene, x, z, scale) {
    const s = scale || 1.0;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(s);
    const trunk = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 4.2, 1.1),
      new THREE.MeshStandardMaterial({ color: "#5e3c25", roughness: 0.9 })
    );
    trunk.position.y = 2.1;
    g.add(trunk);
    const leafMat = new THREE.MeshStandardMaterial({ color: "#2d8a4b", roughness: 0.8 });
    const crown1 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.4, 4.2), leafMat);
    crown1.position.y = 5.0;
    g.add(crown1);
    const crown2 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.0, 2.8), leafMat);
    crown2.position.y = 6.9;
    g.add(crown2);
    scene.add(g);
  }

  function addBlockyCar(scene, x, z, bodyHex) {
    const car = new THREE.Group();
    car.position.set(x, 0, z);
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyHex || "#ff3b5c", roughness: 0.35, metalness: 0.25 });
    const glassMat = new THREE.MeshStandardMaterial({ color: "#6ec6ff", roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.78 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: "#15171e", roughness: 0.9 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 6.4), bodyMat);
    chassis.position.y = 1.15;
    chassis.castShadow = true;
    car.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.2, 3.2), glassMat);
    cabin.position.set(0, 2.35, -0.3);
    car.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.28, 3.4), bodyMat);
    roof.position.set(0, 3.0, -0.3);
    car.add(roof);

    for (const wx of [-1.72, 1.72]) {
      for (const wz of [-2.0, 2.0]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.05, 1.05), wheelMat);
        w.position.set(wx, 0.55, wz);
        car.add(w);
      }
    }

    // Glowing headlights facing +Z
    const hlMat = new THREE.MeshBasicMaterial({ color: "#fff5c2", fog: false });
    for (const hx of [-1.1, 1.1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.38, 0.15), hlMat);
      hl.position.set(hx, 1.15, 3.22);
      car.add(hl);
    }
    const hlLight = new THREE.PointLight("#ffedb0", 1.8, 16);
    hlLight.position.set(0, 1.2, 5.2);
    car.add(hlLight);

    scene.add(car);
    return car;
  }

  function buildScaryHallway(scene, world) {
    scene.background = new THREE.Color("#0b0a14");
    scene.fog = new THREE.FogExp2("#0b0a14", 0.025);

    scene.add(new THREE.HemisphereLight("#4a558c", "#18101c", 0.78));
    const dir = new THREE.DirectionalLight("#9eb4ff", 0.68);
    dir.position.set(6, 14, 10);
    dir.castShadow = true;
    scene.add(dir);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 140),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#1e1d2b", "#2d2b40", 3, 28), roughness: 0.42, metalness: 0.15 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -45;
    floor.receiveShadow = true;
    scene.add(floor);

    // Subtle red emergency guide strips along walls
    const stripMat = new THREE.MeshBasicMaterial({ color: "#ff2e44", fog: false });
    for (const sx of [-6.0, 6.0]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 130), stripMat);
      strip.position.set(sx, 0.04, -45);
      scene.add(strip);
    }

    const wallMat = new THREE.MeshStandardMaterial({ map: makeStudTexture("#2b263d", "#36304c", 16, 3, "rgba(0,0,0,0.28)"), roughness: 0.78 });
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1, 13, 140), wallMat);
    leftWall.position.set(-7.2, 6.5, -45);
    scene.add(leftWall);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1, 13, 140), wallMat);
    rightWall.position.set(7.2, 6.5, -45);
    scene.add(rightWall);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(15.5, 1, 140), new THREE.MeshStandardMaterial({ color: "#141220", roughness: 0.9 }));
    ceil.position.set(0, 12.8, -45);
    scene.add(ceil);

    const doorMat = new THREE.MeshStandardMaterial({ color: "#4a2e22", roughness: 0.75 });
    const lockerMat = new THREE.MeshStandardMaterial({ color: "#2d4c6e", roughness: 0.5, metalness: 0.35 });
    const frameMat = new THREE.MeshStandardMaterial({ color: "#181523", roughness: 0.65 });
    const lamps = [];

    for (let i = 0; i < 11; i++) {
      const z = 10 - i * 11;
      const arch = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.9, 1.0), frameMat);
      arch.position.set(0, 11.7, z);
      scene.add(arch);

      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 12, 1.1), frameMat);
        pillar.position.set(side * 6.5, 6, z);
        scene.add(pillar);

        if (i % 2 === 0) {
          const door = new THREE.Mesh(new THREE.BoxGeometry(0.35, 6.4, 3.2), doorMat);
          door.position.set(side * 6.6, 3.2, z - 5.5);
          scene.add(door);
          const knob = new THREE.Mesh(
            new THREE.SphereGeometry(0.18, 8, 8),
            new THREE.MeshStandardMaterial({ color: "#f6c945", metalness: 0.7, roughness: 0.25 })
          );
          knob.position.set(side * 6.32, 3.0, z - 4.4);
          scene.add(knob);
        } else {
          // School lockers on alternating bays
          const locker = new THREE.Mesh(new THREE.BoxGeometry(1.15, 5.8, 3.6), lockerMat);
          locker.position.set(side * 6.1, 2.9, z - 5.5);
          scene.add(locker);
        }
      }

      const bulb = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.24, 0.7),
        new THREE.MeshBasicMaterial({ color: i % 3 === 1 ? "#ff6b52" : "#ffd8a6" })
      );
      bulb.position.set(0, 12.1, z);
      scene.add(bulb);
      if (i % 2 === 0 && i < 8) {
        const pt = new THREE.PointLight(i % 4 === 2 ? "#ff4e42" : "#ffbe73", 2.2, 22);
        pt.position.set(0, 10.6, z);
        scene.add(pt);
        lamps.push({ light: pt, phase: i * 1.7 });
      }
    }

    const portalFrame = new THREE.Mesh(new THREE.BoxGeometry(6.8, 8.8, 0.8), new THREE.MeshStandardMaterial({ color: "#191522" }));
    portalFrame.position.set(0, 4.4, -76);
    scene.add(portalFrame);
    const portalCore = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 7.6),
      new THREE.MeshBasicMaterial({ color: "#ff2540", transparent: true, opacity: 0.9, fog: false })
    );
    portalCore.position.set(0, 4.4, -75.5);
    scene.add(portalCore);
    const portalLight = new THREE.PointLight("#ff2540", 3.5, 36);
    portalLight.position.set(0, 4.5, -72);
    scene.add(portalLight);

    addAmbientParticles(scene, world, 140, 12, 11, 80, "#ffd8c4", 0.14, 0.45);
    world.lamps = lamps;
    world.portalLight = portalLight;
  }

  function buildSchoolClassroom(scene, world) {
    scene.background = new THREE.Color("#141928");
    scene.fog = new THREE.FogExp2("#141928", 0.020);

    scene.add(new THREE.HemisphereLight("#8fa8ff", "#251c22", 0.72));
    const ceilLight = new THREE.PointLight("#ffe6b8", 2.6, 38);
    ceilLight.position.set(0, 10.5, 0);
    scene.add(ceilLight);
    const backGlow = new THREE.DirectionalLight("#a8c2ff", 0.65);
    backGlow.position.set(8, 14, 14);
    backGlow.castShadow = true;
    scene.add(backGlow);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 34),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#393e52", "#474d66", 6, 8), roughness: 0.65 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ map: makeStudTexture("#5c6378", "#6b738c", 8, 4), roughness: 0.8 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(24, 12, 1), wallMat);
    backWall.position.set(0, 6, -14);
    scene.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1, 12, 34), wallMat);
    leftWall.position.set(-12, 6, 0);
    scene.add(leftWall);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1, 12, 34), wallMat);
    rightWall.position.set(12, 6, 0);
    scene.add(rightWall);

    // Chalkboard on back wall raised cleanly above characters' heads
    const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(11.6, 5.2, 0.4), new THREE.MeshStandardMaterial({ color: "#5e3c25" }));
    boardFrame.position.set(0, 8.1, -13.3);
    scene.add(boardFrame);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 4.5), new THREE.MeshBasicMaterial({ map: makeChalkboardTexture(), fog: false }));
    board.position.set(0, 8.1, -13.08);
    scene.add(board);

    // Classroom desks in neat rows
    const woodMat = new THREE.MeshStandardMaterial({ color: "#9c6d3e", roughness: 0.72 });
    const metalMat = new THREE.MeshStandardMaterial({ color: "#2b303c", roughness: 0.45, metalness: 0.5 });
    for (const rowZ of [-7.5, -2.5]) {
      for (const colX of [-6.4, 6.4]) {
        const top = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.35, 2.2), woodMat);
        top.position.set(colX, 2.2, rowZ);
        top.castShadow = true;
        scene.add(top);
        const leg = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.1, 1.7), metalMat);
        leg.position.set(colX, 1.05, rowZ);
        scene.add(leg);
      }
    }

    // Moonlit window glow on left wall
    for (const wz of [-8, 0]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 4.8), new THREE.MeshBasicMaterial({ color: "#3d62a8", fog: false }));
      win.rotation.y = Math.PI / 2;
      win.position.set(-11.4, 6.4, wz);
      scene.add(win);
    }

    addAmbientParticles(scene, world, 90, 18, 10, 22, "#dfe8ff", 0.14, 0.32);
    world.lamps = [{ light: ceilLight, phase: 0.6 }];
  }

  function buildObbyNeon(scene, world) {
    scene.background = new THREE.Color("#161038");
    scene.fog = new THREE.FogExp2("#1f1650", 0.015);

    scene.add(new THREE.HemisphereLight("#7ce8ff", "#ff4da6", 0.95));
    const dir = new THREE.DirectionalLight("#fff1d0", 1.15);
    dir.position.set(16, 28, 18);
    dir.castShadow = true;
    scene.add(dir);

    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(18, 32),
      new THREE.MeshBasicMaterial({ color: "#ff72a6", fog: false })
    );
    sun.position.set(0, 20, -95);
    scene.add(sun);

    const lava = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshBasicMaterial({ color: "#ff2a6d", transparent: true, opacity: 0.62, fog: false })
    );
    lava.rotation.x = -Math.PI / 2;
    lava.position.y = -11;
    scene.add(lava);

    const colors = ["#00e5ff", "#ff4da6", "#ffe600", "#6bff6b", "#a86bff"];
    const platforms = [];
    const coins = [];
    for (let i = 0; i < 16; i++) {
      const c = colors[i % colors.length];
      const plat = new THREE.Mesh(
        new THREE.BoxGeometry(i === 0 ? 10 : 5.4, 1.3, i === 0 ? 10 : 5.4),
        new THREE.MeshStandardMaterial({
          map: makeStudTexture(c, "#ffffff22", 2, 2),
          roughness: 0.35,
          metalness: 0.15,
          emissive: new THREE.Color(c),
          emissiveIntensity: 0.18,
        })
      );
      const x = i === 0 ? 0 : Math.sin(i * 0.95) * 4.5;
      const y = -0.65 + i * 0.85;
      const z = 4 - i * 8.2;
      plat.position.set(x, y, z);
      plat.receiveShadow = true;
      scene.add(plat);
      const entry = { mesh: plat, baseY: y, phase: i * 0.7 };
      if (i > 0 && i % 3 === 0) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(2.6, 0.24, 12, 32),
          new THREE.MeshBasicMaterial({ color: "#ffe600", fog: false })
        );
        ring.position.set(x, y + 3.8, z);
        scene.add(ring);
        entry.ring = ring;
      } else if (i > 0) {
        const coin = new THREE.Mesh(
          new THREE.CylinderGeometry(0.85, 0.85, 0.26, 16),
          new THREE.MeshBasicMaterial({ color: "#ffe600", fog: false })
        );
        coin.rotation.x = Math.PI / 2;
        coin.position.set(x, y + 2.8, z);
        scene.add(coin);
        coins.push({ mesh: coin, baseY: y + 2.8, phase: i });
      }
      platforms.push(entry);
    }

    addAmbientParticles(scene, world, 180, 34, 24, 90, "#7ce8ff", 0.22, 0.55);
    world.platforms = platforms;
    world.coins = coins;
    world.lava = lava;
  }

  function buildLavaTower(scene, world) {
    scene.background = new THREE.Color("#26080b");
    scene.fog = new THREE.FogExp2("#2c090c", 0.018);

    scene.add(new THREE.HemisphereLight("#ff9852", "#ff2600", 0.88));
    const lavaGlow = new THREE.PointLight("#ff4d00", 4.5, 48);
    lavaGlow.position.set(0, -1, 0);
    scene.add(lavaGlow);

    const lava = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.MeshBasicMaterial({ color: "#ff4500", fog: false })
    );
    lava.rotation.x = -Math.PI / 2;
    lava.position.y = -3.8;
    scene.add(lava);

    // Towering rocky obby pillars surrounding the sides/back (keep +Z camera lane clear)
    const rockMat = new THREE.MeshStandardMaterial({ map: makeStudTexture("#3b2829", "#4f3436", 2, 10), roughness: 0.9 });
    for (let i = 0; i < 6; i++) {
      const ang = Math.PI * 0.68 + (i / 5) * Math.PI * 1.64; // open front camera arc
      const col = new THREE.Mesh(new THREE.BoxGeometry(5.5, 48, 5.5), rockMat);
      col.position.set(Math.cos(ang) * 26, 16, Math.sin(ang) * 26 - 12);
      scene.add(col);
    }

    const platMat = new THREE.MeshStandardMaterial({
      map: makeStudTexture("#6e524e", "#87635e", 2, 2),
      roughness: 0.65,
      emissive: new THREE.Color("#ff3300"),
      emissiveIntensity: 0.12,
    });
    const safeStart = new THREE.Mesh(new THREE.BoxGeometry(9, 1.4, 9), platMat);
    safeStart.position.set(0, -0.7, 2);
    scene.add(safeStart);

    for (let i = 1; i < 10; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.1, 4.8), platMat);
      p.position.set(Math.sin(i * 1.1) * 5.2, -0.7 + i * 1.6, 2 - i * 4.5);
      scene.add(p);
    }

    addAmbientParticles(scene, world, 170, 26, 18, 42, "#ffae38", 0.24, 1.25);
    world.lava = lava;
    world.lavaGlow = lavaGlow;
  }

  function buildBrookhavenStreet(scene, world) {
    scene.background = new THREE.Color("#101b36");
    scene.fog = new THREE.FogExp2("#142244", 0.014);

    scene.add(new THREE.HemisphereLight("#8ab8ff", "#1c2838", 0.88));
    const moon = new THREE.DirectionalLight("#cde0ff", 0.98);
    moon.position.set(-14, 24, 12);
    moon.castShadow = true;
    scene.add(moon);

    const moonDisk = new THREE.Mesh(
      new THREE.CircleGeometry(7, 24),
      new THREE.MeshBasicMaterial({ color: "#f4f6d8", fog: false })
    );
    moonDisk.position.set(-18, 28, -85);
    scene.add(moonDisk);

    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 160),
      new THREE.MeshStandardMaterial({ color: "#282c38", roughness: 0.85 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.z = -35;
    road.receiveShadow = true;
    scene.add(road);

    const dashMat = new THREE.MeshBasicMaterial({ color: "#ffd84d" });
    for (let i = 0; i < 18; i++) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 3.2), dashMat);
      dash.position.set(0, 0.02, 20 - i * 8);
      scene.add(dash);
    }

    const grassTex = makeStudTexture("#2f7d45", "#3d9454", 8, 24);
    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(
        new THREE.BoxGeometry(4, 0.4, 160),
        new THREE.MeshStandardMaterial({ color: "#8e96a8", roughness: 0.7 })
      );
      walk.position.set(side * 9, 0.2, -35);
      walk.receiveShadow = true;
      scene.add(walk);

      const lawn = new THREE.Mesh(
        new THREE.BoxGeometry(36, 0.3, 160),
        new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.85 })
      );
      lawn.position.set(side * 29, 0.15, -35);
      scene.add(lawn);
    }

    // Blocky houses, trees, parked car & streetlamps
    const houseColors = ["#e8d8c8", "#c8ddf2", "#f2cfcf", "#d6ebd3"];
    const roofColors = ["#6e3b34", "#33425c", "#4b3832", "#3a4f41"];
    for (let i = 0; i < 6; i++) {
      const z = 4 - i * 18;
      for (const side of [-1, 1]) {
        const house = new THREE.Mesh(
          new THREE.BoxGeometry(10, 7.5, 11),
          new THREE.MeshStandardMaterial({ color: houseColors[(i + (side > 0 ? 1 : 0)) % 4], roughness: 0.7 })
        );
        house.position.set(side * 19, 3.75, z);
        scene.add(house);
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(11.4, 1.4, 12.2),
          new THREE.MeshStandardMaterial({ color: roofColors[(i + (side > 0 ? 2 : 0)) % 4], roughness: 0.8 })
        );
        roof.position.set(side * 19, 8.1, z);
        scene.add(roof);
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(0.3, 2.2, 2.6),
          new THREE.MeshBasicMaterial({ color: i === 2 && side === -1 ? "#ff4040" : "#ffdf85", fog: false })
        );
        win.position.set(side * 13.9, 4.6, z);
        scene.add(win);

        addBlockyTree(scene, side * 12.2, z - 8.5, 0.9 + (i % 2) * 0.18);

        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.32, 7.2, 0.32), new THREE.MeshStandardMaterial({ color: "#1d2432" }));
        pole.position.set(side * 7.8, 3.6, z + 5);
        scene.add(pole);
        const lampHead = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 1.1), new THREE.MeshBasicMaterial({ color: "#ffe9a3", fog: false }));
        lampHead.position.set(side * 7.4, 7.3, z + 5);
        scene.add(lampHead);
        if (i < 3) {
          const pt = new THREE.PointLight("#ffcf70", 1.8, 22);
          pt.position.set(side * 7.2, 6.8, z + 5);
          scene.add(pt);
        }
      }
    }

    // Parked blocky car along right curb
    addBlockyCar(scene, 4.4, -10.5, "#ff3b5c");
    addAmbientParticles(scene, world, 90, 26, 16, 70, "#ffffff", 0.14, 0.35);
  }

  function buildBrookhavenDay(scene, world) {
    scene.background = new THREE.Color("#6ec8ff");
    scene.fog = new THREE.FogExp2("#9ddbff", 0.008);

    scene.add(new THREE.HemisphereLight("#d8f1ff", "#5c9e47", 1.15));
    const sunLight = new THREE.DirectionalLight("#fff6d9", 1.25);
    sunLight.position.set(18, 30, 16);
    sunLight.castShadow = true;
    scene.add(sunLight);

    // Bright sun + fluffy blocky clouds
    const sunDisk = new THREE.Mesh(
      new THREE.CircleGeometry(7.5, 24),
      new THREE.MeshBasicMaterial({ color: "#ffe96b", fog: false })
    );
    sunDisk.position.set(-16, 28, -82);
    scene.add(sunDisk);

    const cloudMat = new THREE.MeshBasicMaterial({ color: "#ffffff", fog: false });
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Group();
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(9, 2.6, 3.2), cloudMat);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.2, 2.8), cloudMat);
      b2.position.set(0.8, 1.8, 0);
      c.add(b1, b2);
      c.position.set(-24 + i * 11, 20 + (i % 3) * 3.8, -58 - (i % 2) * 14);
      scene.add(c);
    }

    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 160),
      new THREE.MeshStandardMaterial({ color: "#525866", roughness: 0.85 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.z = -35;
    road.receiveShadow = true;
    scene.add(road);

    const dashMat = new THREE.MeshBasicMaterial({ color: "#ffe64d" });
    for (let i = 0; i < 18; i++) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 3.2), dashMat);
      dash.position.set(0, 0.02, 20 - i * 8);
      scene.add(dash);
    }

    const grassTex = makeStudTexture("#49b34e", "#5ec963", 8, 24);
    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(
        new THREE.BoxGeometry(4, 0.4, 160),
        new THREE.MeshStandardMaterial({ color: "#d5dbe6", roughness: 0.68 })
      );
      walk.position.set(side * 9, 0.2, -35);
      walk.receiveShadow = true;
      scene.add(walk);

      const lawn = new THREE.Mesh(
        new THREE.BoxGeometry(36, 0.3, 160),
        new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.85 })
      );
      lawn.position.set(side * 29, 0.15, -35);
      scene.add(lawn);
    }

    const houseColors = ["#fff1dc", "#d8ecff", "#ffe0eb", "#dff7d6"];
    const roofColors = ["#ff6b6b", "#4dabf7", "#ff9f43", "#51cf66"];
    for (let i = 0; i < 6; i++) {
      const z = 4 - i * 18;
      for (const side of [-1, 1]) {
        const house = new THREE.Mesh(
          new THREE.BoxGeometry(10, 7.5, 11),
          new THREE.MeshStandardMaterial({ color: houseColors[(i + (side > 0 ? 1 : 0)) % 4], roughness: 0.65 })
        );
        house.position.set(side * 19, 3.75, z);
        scene.add(house);
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(11.4, 1.4, 12.2),
          new THREE.MeshStandardMaterial({ color: roofColors[(i + (side > 0 ? 2 : 0)) % 4], roughness: 0.72 })
        );
        roof.position.set(side * 19, 8.1, z);
        scene.add(roof);
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(0.3, 2.2, 2.6),
          new THREE.MeshBasicMaterial({ color: "#aee6ff", fog: false })
        );
        win.position.set(side * 13.9, 4.6, z);
        scene.add(win);
        addBlockyTree(scene, side * 12.2, z - 8.5, 0.92 + (i % 2) * 0.16);
      }
    }

    // Bright pink dream car parked at curb (matches the story!)
    addBlockyCar(scene, 4.5, -10.5, "#ff6ad5");
    addAmbientParticles(scene, world, 70, 26, 16, 65, "#fff8c4", 0.16, 0.35);
  }

  function makeDollarTexture(repeatX, repeatY) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#53b85d";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#2b7333";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 240, 112);
    ctx.fillStyle = "#8ce08e";
    ctx.beginPath();
    ctx.ellipse(128, 64, 52, 36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1f5926";
    ctx.font = "bold 62px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("$", 128, 66);
    ctx.font = "bold 24px Arial, sans-serif";
    ctx.fillText("1", 32, 32);
    ctx.fillText("1", 224, 98);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    return tex;
  }

  function makeRoofTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#485060";
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = "rgba(0,0,0,0.3)";
    ctx.lineWidth = 3;
    for (let y = 0; y < 128; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
      const off = (y / 16) % 2 === 0 ? 0 : 16;
      for (let x = off; x < 128; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    return tex;
  }

  function makeSignTexture(label, bgHex, textHex) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = bgHex || "#f8fafc";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 150);
    ctx.fillStyle = textHex || "#16a34a";
    let fSize = 92;
    const text = String(label || "");
    ctx.font = `bold ${fSize}px Arial, sans-serif`;
    while (fSize > 34 && ctx.measureText(text).width > 456) {
      fSize -= 4;
      ctx.font = `bold ${fSize}px Arial, sans-serif`;
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 256, 84);
    return new THREE.CanvasTexture(canvas);
  }

  function makeClockTexture(timeStr) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#12151e";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 120);
    ctx.fillStyle = "#ff4d5a";
    ctx.font = "bold 76px Consolas, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(timeStr || "7:00", 128, 66);
    return new THREE.CanvasTexture(canvas);
  }

  function addGableHouse(scene, x, z, bodyHex, rotY) {
    const h = new THREE.Group();
    h.position.set(x, 0, z);
    h.rotation.y = rotY || 0;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 7.2, 11.5),
      new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.72 })
    );
    body.position.y = 3.6;
    body.castShadow = true;
    body.receiveShadow = true;
    h.add(body);

    // Pitched shingle gable roof using 4-sided cone/prism geometry
    const roofGeom = new THREE.ConeGeometry(8.6, 4.4, 4);
    roofGeom.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(
      roofGeom,
      new THREE.MeshStandardMaterial({ map: makeRoofTexture(), roughness: 0.85 })
    );
    roof.scale.set(1.06, 1.0, 1.12);
    roof.position.y = 9.35;
    roof.castShadow = true;
    h.add(roof);

    // Chimney
    const chim = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 3.0, 1.5),
      new THREE.MeshStandardMaterial({ color: "#8c4a3c", roughness: 0.88 })
    );
    chim.position.set(2.8, 10.1, -2.2);
    h.add(chim);

    // Framed windows + door on +X side facing road
    const frameMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 });
    const glassMat = new THREE.MeshStandardMaterial({ color: "#8bd4ff", roughness: 0.15, metalness: 0.35 });
    for (const wz of [-3.0, 3.0]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.5, 2.7), frameMat);
      f.position.set(5.28, 4.3, wz);
      h.add(f);
      const g = new THREE.Mesh(new THREE.BoxGeometry(0.36, 2.0, 2.2), glassMat);
      g.position.set(5.28, 4.3, wz);
      h.add(g);
    }
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 3.9, 2.0),
      new THREE.MeshStandardMaterial({ color: "#6e4229", roughness: 0.75 })
    );
    door.position.set(5.28, 1.95, 0);
    h.add(door);

    scene.add(h);
    return h;
  }

  function makePropTexture(propType, repeatX, repeatY) {
    const pt = (propType || "dollar").toLowerCase();
    if (pt === "dollar") return makeDollarTexture(repeatX, repeatY);

    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");

    if (pt === "pizza") {
      // Bright cheesy pepperoni pizza tile
      ctx.fillStyle = "#facc15";
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = "#d97706";
      ctx.lineWidth = 14;
      ctx.strokeRect(7, 7, 242, 242);
      // Melted cheese highlights
      ctx.fillStyle = "#fde047";
      for (const [cx, cy, r] of [[68, 70, 28], [180, 90, 24], [120, 185, 30]]) {
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      }
      // Pepperoni slices
      ctx.fillStyle = "#dc2626";
      ctx.strokeStyle = "#991b1b";
      ctx.lineWidth = 5;
      for (const [px, py, r] of [[72, 82, 26], [176, 86, 28], [128, 172, 30], [192, 198, 22], [58, 196, 22]]) {
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    } else if (pt === "coin") {
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 14;
      ctx.strokeRect(7, 7, 242, 242);
      ctx.fillStyle = "#fde047";
      ctx.beginPath(); ctx.arc(128, 128, 88, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#d97706";
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.fillStyle = "#b45309";
      ctx.font = "bold 104px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("$", 128, 134);
    } else if (pt === "heart") {
      ctx.fillStyle = "#ff85b3";
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = "#e11d48";
      ctx.lineWidth = 10;
      ctx.strokeRect(6, 6, 244, 244);
      ctx.fillStyle = "#f43f5e";
      ctx.beginPath();
      ctx.moveTo(128, 206);
      ctx.bezierCurveTo(32, 146, 36, 54, 128, 96);
      ctx.bezierCurveTo(220, 54, 224, 146, 128, 206);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.beginPath(); ctx.ellipse(90, 102, 16, 10, -0.5, 0, Math.PI * 2); ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    return tex;
  }

  function addDollarRain(scene, world, count, spreadX, spreadZ, maxY, speed) {
    const pt = (state.propType || "dollar").toLowerCase();
    const tex = makePropTexture(pt, 1, 1);
    const geom =
      pt === "coin"
        ? new THREE.CylinderGeometry(0.68, 0.68, 0.16, 16)
        : pt === "pizza"
        ? new THREE.BoxGeometry(1.35, 0.22, 1.35)
        : pt === "heart"
        ? new THREE.BoxGeometry(1.18, 0.26, 1.18)
        : new THREE.BoxGeometry(1.5, 0.08, 0.82);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42 });
    const bills = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geom, mat);
      const bx = (hash(i * 3.7) - 0.5) * spreadX;
      const by = hash(i * 9.1) * maxY + 1.5;
      const bz = (hash(i * 5.3) - 0.5) * spreadZ;
      m.position.set(bx, by, bz);
      scene.add(m);
      bills.push({
        mesh: m,
        bx,
        by,
        bz,
        rx: hash(i * 1.9) * 3.0,
        ry: hash(i * 2.3) * 3.0,
        sp: (speed || 3.4) * (0.75 + hash(i * 4.1) * 0.65),
        maxY,
      });
    }
    world.bills = bills;
  }

  function buildHussTownBase(scene, world, opts) {
    const o = opts || {};
    scene.background = new THREE.Color("#56b4ff");
    scene.fog = new THREE.FogExp2("#8fd0ff", 0.0065);

    scene.add(new THREE.HemisphereLight("#e0f4ff", "#63b34f", 1.15));
    const sun = new THREE.DirectionalLight("#fff7dc", 1.25);
    sun.position.set(22, 36, 20);
    sun.castShadow = true;
    scene.add(sun);

    // Blocky fluffy white clouds
    const cloudMat = new THREE.MeshBasicMaterial({ color: "#ffffff", fog: false });
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Group();
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(11, 2.8, 4.0), cloudMat);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.4, 3.2), cloudMat);
      b2.position.set(1.2, 1.9, 0);
      c.add(b1, b2);
      c.position.set(-32 + i * 11, 22 + (i % 3) * 4.5, -55 - (i % 2) * 18);
      scene.add(c);
    }

    // Road (either crisp asphalt with white dashes OR solid prop-paved street!)
    const roadMat = o.moneyStreet
      ? new THREE.MeshStandardMaterial({ map: makePropTexture(state.propType, 4, 28), roughness: 0.55 })
      : new THREE.MeshStandardMaterial({ color: "#3d424c", roughness: 0.85 });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(14, 170), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.z = -38;
    road.receiveShadow = true;
    scene.add(road);

    if (!o.moneyStreet) {
      const dashMat = new THREE.MeshBasicMaterial({ color: "#ffffff" });
      for (let i = 0; i < 20; i++) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 3.4), dashMat);
        dash.position.set(0, 0.03, 22 - i * 8);
        scene.add(dash);
      }
    }

    const grassTex = makeStudTexture("#4db346", "#5ec757", 10, 28);
    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 0.36, 170),
        new THREE.MeshStandardMaterial({ color: "#d8dde6", roughness: 0.65 })
      );
      walk.position.set(side * 9.1, 0.18, -38);
      walk.receiveShadow = true;
      scene.add(walk);

      const lawn = new THREE.Mesh(
        new THREE.BoxGeometry(42, 0.24, 170),
        new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.85 })
      );
      lawn.position.set(side * 32.0, 0.12, -38);
      scene.add(lawn);
    }

    // Suburban gable-roof houses lining both sides
    const hColors = ["#f4f1ea", "#dbeafe", "#ffedd5", "#e2f5dc", "#fce7f3"];
    for (let i = 0; i < 5; i++) {
      const z = 4 - i * 19;
      addGableHouse(scene, -20, z, hColors[i % hColors.length], 0);
      addGableHouse(scene, 20, z, hColors[(i + 2) % hColors.length], Math.PI);
      addBlockyTree(scene, -12.6, z - 9.0, 0.96);
      addBlockyTree(scene, 12.6, z - 9.0, 0.92);
    }

    // Stylized "BANK" building at the far end of the street
    const bank = new THREE.Group();
    bank.position.set(0, 0, -78);
    const bankBody = new THREE.Mesh(
      new THREE.BoxGeometry(22, 13, 14),
      new THREE.MeshStandardMaterial({ color: "#e8edf5", roughness: 0.6 })
    );
    bankBody.position.y = 6.5;
    bank.add(bankBody);
    for (const px of [-7.5, -2.5, 2.5, 7.5]) {
      const col = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 8.6, 1.6),
        new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.5 })
      );
      col.position.set(px, 4.3, 7.3);
      bank.add(col);
    }
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 4.0),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("BANK", "#f8fafc", "#16a34a"), fog: false })
    );
    sign.position.set(0, 10.9, 7.42);
    bank.add(sign);
    scene.add(bank);

    // Optional black convertible car
    if (o.hasCar !== false) {
      addBlockyCar(scene, 3.8, -11.5, "#1f2430");
    }

    // Optional flooded prop sea up to the rooftops!
    if (o.flooded) {
      const sea = new THREE.Mesh(
        new THREE.PlaneGeometry(180, 180),
        new THREE.MeshStandardMaterial({ map: makePropTexture(state.propType, 18, 18), roughness: 0.55 })
      );
      sea.rotation.x = -Math.PI / 2;
      sea.position.set(0, 7.15, -30);
      scene.add(sea);
      world.moneySea = sea;
    }

    if (o.rainCount) {
      addDollarRain(scene, world, o.rainCount, o.flooded ? 36 : 20, o.flooded ? 48 : 34, 24, 4.6);
    }
  }

  function buildHussBedroom(scene, world) {
    scene.background = new THREE.Color("#f5e8d2");
    scene.fog = new THREE.FogExp2("#f5e8d2", 0.012);

    scene.add(new THREE.HemisphereLight("#fff9eb", "#c79a6b", 1.15));
    const sun = new THREE.DirectionalLight("#fff2cf", 1.1);
    sun.position.set(10, 16, 12);
    sun.castShadow = true;
    scene.add(sun);

    // Floor covered in story prop tiles!
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshStandardMaterial({ map: makePropTexture(state.propType, 8, 10), roughness: 0.55 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: "#f7ecd9", roughness: 0.85 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 1), wallMat);
    backWall.position.set(0, 7, -10);
    scene.add(backWall);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1, 14, 24), wallMat);
    leftWall.position.set(-11, 7, 0);
    scene.add(leftWall);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1, 14, 24), wallMat);
    rightWall.position.set(11, 7, 0);
    scene.add(rightWall);

    // Blue-sky window
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 5.2),
      new THREE.MeshBasicMaterial({ color: "#6ec8ff", fog: false })
    );
    win.position.set(3.2, 6.8, -9.4);
    scene.add(win);

    // Cozy bed
    const bedBase = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 1.8, 9.2),
      new THREE.MeshStandardMaterial({ color: "#7a4d30", roughness: 0.78 })
    );
    bedBase.position.set(-4.2, 0.9, -3.5);
    scene.add(bedBase);
    const blanket = new THREE.Mesh(
      new THREE.BoxGeometry(6.5, 0.9, 6.8),
      new THREE.MeshStandardMaterial({ color: "#3b82f6", roughness: 0.68 })
    );
    blanket.position.set(-4.2, 2.0, -2.5);
    scene.add(blanket);
    const pillow = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.9, 2.2),
      new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.7 })
    );
    pillow.position.set(-4.2, 2.1, -6.5);
    scene.add(pillow);

    // Nightstand + crisp 7:00 digital alarm clock!
    const stand = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 2.6, 2.6),
      new THREE.MeshStandardMaterial({ color: "#8c5b3b", roughness: 0.72 })
    );
    stand.position.set(2.4, 1.3, -6.5);
    scene.add(stand);
    const clock = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 1.15, 0.9),
      new THREE.MeshBasicMaterial({ map: makeClockTexture("7:00"), fog: false })
    );
    clock.position.set(2.4, 3.18, -6.4);
    scene.add(clock);

    // Exploding raining dollar bills inside bedroom
    addDollarRain(scene, world, 42, 16, 14, 13, 5.2);
  }

  // ===== SKY TOWER WORLDS ("Floor Fifty" — HUSS! HUSS! HUSS!) =====
  function addBlockyDog(scene, x, y, z, furHex, yaw) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw || 0;
    const fur = new THREE.MeshStandardMaterial({ color: furHex || "#eab308", roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: "#1f2937", roughness: 0.5 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 2.0), fur);
    body.position.y = 0.95;
    g.add(body);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.85, 0.95), fur);
    head.position.set(0, 1.45, 1.15);
    g.add(head);
    for (const ex of [-0.32, 0.32]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.36, 0.24), fur);
      ear.position.set(ex, 1.98, 1.05);
      g.add(ear);
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.08), dark);
      eye.position.set(ex * 0.8, 1.52, 1.63);
      g.add(eye);
    }
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.2), dark);
    nose.position.set(0, 1.32, 1.68);
    g.add(nose);
    const legs = [];
    for (const lx of [-0.34, 0.34]) {
      for (const lz of [-0.65, 0.65]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.65, 0.28), fur);
        l.position.set(lx, 0.32, lz);
        g.add(l);
        legs.push(l);
      }
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.7), fur);
    tail.position.set(0, 1.25, -1.25);
    tail.rotation.x = 0.6;
    g.add(tail);
    scene.add(g);
    return { group: g, legs, tail, baseY: y };
  }

  function addSkyBackdrop(scene, skyColor) {
    scene.background = new THREE.Color(skyColor || "#60b8ff");
    scene.fog = new THREE.FogExp2(skyColor || "#8cd0ff", 0.0055);
    const towerColors = ["#cbd5e1", "#94a3b8", "#e2e8f0", "#7dd3fc"];
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 1.4 - Math.PI * 1.2;
      const dist = 62 + (i % 3) * 14;
      const h = 38 + (i % 4) * 20;
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(10 + (i % 3) * 4, h, 10 + (i % 2) * 4),
        new THREE.MeshStandardMaterial({ color: towerColors[i % towerColors.length], roughness: 0.45, metalness: 0.2 })
      );
      b.position.set(Math.cos(ang) * dist, h * 0.5 - 12, Math.sin(ang) * dist - 22);
      scene.add(b);
    }
    const cloudMat = new THREE.MeshBasicMaterial({ color: "#ffffff", fog: false });
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(12, 2.8, 4.5), cloudMat);
      c.position.set(-28 + i * 12, 26 + (i % 3) * 5, -56 - (i % 2) * 14);
      scene.add(c);
    }
  }

  function buildSkyLobby(scene, world) {
    addSkyBackdrop(scene, "#74c2ff");
    scene.add(new THREE.HemisphereLight("#eef8ff", "#cbd5e1", 1.2));
    const sun = new THREE.DirectionalLight("#fff7e0", 1.15);
    sun.position.set(16, 30, 18);
    sun.castShadow = true;
    scene.add(sun);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(38, 42),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#f1f5f9", "#dbeafe", 8, 8), roughness: 0.25, metalness: 0.12 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.45 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(36, 20, 1.2), wallMat);
    backWall.position.set(-2, 10, -14);
    scene.add(backWall);

    // Golden Elevator frame + doors
    const goldMat = new THREE.MeshStandardMaterial({ color: "#f59e0b", roughness: 0.25, metalness: 0.72 });
    const doorMat = new THREE.MeshStandardMaterial({ color: "#fbbf24", roughness: 0.22, metalness: 0.8 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(7.2, 9.6, 0.8), goldMat);
    frame.position.set(-4.2, 4.8, -13.2);
    scene.add(frame);
    const doorL = new THREE.Mesh(new THREE.BoxGeometry(2.7, 7.6, 0.5), doorMat);
    doorL.position.set(-5.6, 3.8, -13.0);
    scene.add(doorL);
    const doorR = new THREE.Mesh(new THREE.BoxGeometry(2.7, 7.6, 0.5), doorMat);
    doorR.position.set(-2.8, 3.8, -13.0);
    scene.add(doorR);
    const elevSign = new THREE.Mesh(
      new THREE.PlaneGeometry(8.6, 2.5),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("ELEVATOR", "#111827", "#facc15"), fog: false })
    );
    elevSign.position.set(-4.2, 11.4, -12.8);
    scene.add(elevSign);

    const towerSign = new THREE.Mesh(
      new THREE.PlaneGeometry(12.5, 3.2),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("SKY TOWER", "#0f172a", "#38bdf8"), fog: false })
    );
    towerSign.position.set(1.5, 16.0, -12.8);
    scene.add(towerSign);

    // Velvet rope posts leading to elevator
    const postMat = new THREE.MeshStandardMaterial({ color: "#f59e0b", metalness: 0.75, roughness: 0.25 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: "#dc2626", roughness: 0.7 });
    for (const side of [-1, 1]) {
      for (const rz of [-8.5, -3.0, 2.5]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 2.2, 10), postMat);
        post.position.set(-4.2 + side * 3.0, 1.1, rz);
        scene.add(post);
      }
      const rope = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 11.0), ropeMat);
      rope.position.set(-4.2 + side * 3.0, 1.85, -3.0);
      scene.add(rope);
    }

    // Glass STAIRS climbing visibly on the right side!
    const stairSign = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 2.2),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("STAIRS 50F", "#059669", "#ffffff"), fog: false })
    );
    stairSign.position.set(6.5, 11.4, -12.8);
    scene.add(stairSign);
    const stepMat = new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.55 });
    for (let i = 0; i < 12; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.6, 1.4), stepMat);
      st.position.set(6.5, 0.3 + i * 0.72, -4.0 - i * 1.15);
      st.receiveShadow = true;
      scene.add(st);
    }
    const glassMat = new THREE.MeshStandardMaterial({ color: "#7dd3fc", transparent: true, opacity: 0.32, roughness: 0.1 });
    const glassWall = new THREE.Mesh(new THREE.BoxGeometry(0.25, 14, 15), glassMat);
    glassWall.position.set(3.5, 7, -9.5);
    scene.add(glassWall);

    // Cute lobby ramp & dogs (for viral montage!)
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.5, 12.0), new THREE.MeshStandardMaterial({ color: "#38bdf8", roughness: 0.5 }));
    ramp.position.set(2.5, 0.85, -1.5);
    ramp.rotation.x = 0.16;
    scene.add(ramp);
    const dogs = [];
    const dogColors = ["#eab308", "#92400e", "#f8fafc", "#d97706"];
    for (let i = 0; i < 4; i++) {
      dogs.push(addBlockyDog(scene, 0.5 + i * 1.45, 0.25 + (i % 2) * 0.25, 2.2 - i * 0.9, dogColors[i], Math.PI));
    }
    world.dogs = dogs;
    world.hideDogsDefault = true;
  }

  function buildSkyStairwell(scene, world) {
    addSkyBackdrop(scene, "#58b4ff");
    scene.add(new THREE.HemisphereLight("#e0f2fe", "#64748b", 1.15));
    const sun = new THREE.DirectionalLight("#fff8dc", 1.3);
    sun.position.set(20, 32, 16);
    sun.castShadow = true;
    scene.add(sun);

    const stepMat = new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.65 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: "#ef4444" });
    for (let i = -2; i < 20; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.72, 1.8), stepMat);
      st.position.set(1.8, -1.0 + i * 0.78, 8.0 - i * 1.55);
      st.receiveShadow = true;
      scene.add(st);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(7.24, 0.14, 0.22), stripeMat);
      lip.position.set(1.8, -0.64 + i * 0.78, 8.85 - i * 1.55);
      scene.add(lip);
    }

    const glassMat = new THREE.MeshStandardMaterial({ color: "#93c5fd", transparent: true, opacity: 0.26, roughness: 0.08 });
    const railMat = new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.35 });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.22, 34, 42), glassMat);
    glass.position.set(5.5, 10, -8);
    scene.add(glass);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 38), railMat);
    rail.position.set(-1.9, 4.8, -6);
    rail.rotation.x = 0.46;
    scene.add(rail);

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(5.5, 36, 5.5), new THREE.MeshStandardMaterial({ color: "#fde68a", transparent: true, opacity: 0.22 }));
    shaft.position.set(-5.8, 10, -6);
    scene.add(shaft);
    const elevCar = new THREE.Group();
    const carBox = new THREE.Mesh(new THREE.BoxGeometry(4.8, 6.2, 4.8), new THREE.MeshStandardMaterial({ color: "#f59e0b", roughness: 0.25, metalness: 0.65, transparent: true, opacity: 0.85 }));
    elevCar.add(carBox);
    const carWin = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.6, 5.0), new THREE.MeshBasicMaterial({ color: "#e0f2fe" }));
    carWin.position.y = 0.5;
    elevCar.add(carWin);
    elevCar.position.set(-5.8, 2.5, -6);
    scene.add(elevCar);
    world.elevCar = elevCar;

    const floors = ["10F", "20F", "30F", "40F"];
    for (let i = 0; i < floors.length; i++) {
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(4.6, 2.1),
        new THREE.MeshBasicMaterial({ map: makeSignTexture(floors[i], "#0f172a", "#facc15"), fog: false })
      );
      sign.position.set(1.8, 4.5 + i * 3.8, -1.0 - i * 6.5);
      scene.add(sign);
    }
    addAmbientParticles(scene, world, 60, 14, 18, 24, "#ffffff", 0.16, 0.45);
  }

  function buildSkyElevator(scene, world) {
    scene.background = new THREE.Color("#1e293b");
    scene.fog = new THREE.FogExp2("#1e293b", 0.015);
    scene.add(new THREE.HemisphereLight("#fef3c7", "#334155", 1.25));
    const lamp = new THREE.PointLight("#ffe6a8", 3.2, 24);
    lamp.position.set(0, 8.8, 0);
    scene.add(lamp);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#334155", "#475569", 4, 4), roughness: 0.35 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const brassWall = new THREE.MeshStandardMaterial({ color: "#b45309", roughness: 0.3, metalness: 0.65 });
    const panelWall = new THREE.MeshStandardMaterial({ color: "#f59e0b", roughness: 0.28, metalness: 0.72 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(12, 11, 0.8), brassWall);
    back.position.set(0, 5.5, -5.5);
    scene.add(back);
    for (const sx of [-5.8, 5.8]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.8, 11, 12), panelWall);
      side.position.set(sx, 5.5, 0);
      scene.add(side);
    }
    const f30 = new THREE.Mesh(
      new THREE.PlaneGeometry(5.8, 2.2),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("FLOOR 30", "#090d16", "#ff4d5a"), fog: false })
    );
    f30.position.set(0, 8.4, -4.95);
    scene.add(f30);

    const skyWin = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 7.6), new THREE.MeshBasicMaterial({ color: "#7dd3fc", fog: false }));
    skyWin.position.set(3.9, 3.8, -5.0);
    scene.add(skyWin);

    const doorL = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.2, 0.4), panelWall);
    doorL.position.set(-4.3, 4.1, 3.8);
    scene.add(doorL);
    const doorR = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.2, 0.4), panelWall);
    doorR.position.set(4.3, 4.1, 3.8);
    scene.add(doorR);
  }

  function buildSkyOffice(scene, world) {
    addSkyBackdrop(scene, "#7dd3fc");
    scene.add(new THREE.HemisphereLight("#f8fafc", "#94a3b8", 1.2));
    const dir = new THREE.DirectionalLight("#fffbeb", 1.0);
    dir.position.set(10, 20, 12);
    scene.add(dir);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#cbd5e1", "#e2e8f0", 8, 8), roughness: 0.7 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const deskMat = new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.55 });
    const partMat = new THREE.MeshStandardMaterial({ color: "#3b82f6", roughness: 0.65 });
    const monMat = new THREE.MeshBasicMaterial({ color: "#38bdf8", fog: false });
    for (const dx of [-5.2, 0.0, 5.2]) {
      const desk = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.0, 2.2), deskMat);
      desk.position.set(dx, 1.0, -3.5);
      scene.add(desk);
      const part = new THREE.Mesh(new THREE.BoxGeometry(3.9, 3.4, 0.35), partMat);
      part.position.set(dx, 1.7, -4.7);
      scene.add(part);
      const mon = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.1, 0.16), monMat);
      mon.position.set(dx, 2.8, -4.1);
      scene.add(mon);
    }
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(9.0, 2.2),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("OFFICE 22F", "#0f172a", "#38bdf8"), fog: false })
    );
    sign.position.set(0, 9.6, -11.5);
    scene.add(sign);
  }

  function buildSkyCafe(scene, world) {
    scene.background = new THREE.Color("#fff1db");
    scene.fog = new THREE.FogExp2("#fff1db", 0.01);
    scene.add(new THREE.HemisphereLight("#fffbeb", "#d97706", 1.18));
    const lamp = new THREE.PointLight("#fde68a", 2.8, 30);
    lamp.position.set(0, 9.0, 2.0);
    scene.add(lamp);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#d6b99c", "#b08968", 6, 6), roughness: 0.65 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 1), new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.85 }));
    backWall.position.set(0, 7, -8.5);
    scene.add(backWall);

    const counter = new THREE.Mesh(new THREE.BoxGeometry(14, 2.8, 2.8), new THREE.MeshStandardMaterial({ color: "#451a03", roughness: 0.55 }));
    counter.position.set(0, 1.4, -2.5);
    scene.add(counter);

    const machine = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.1, 1.8), new THREE.MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.75, roughness: 0.25 }));
    machine.position.set(3.2, 3.85, -2.5);
    scene.add(machine);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(8.5, 2.6),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("CAFE", "#111827", "#f59e0b"), fog: false })
    );
    sign.position.set(0, 8.6, -7.8);
    scene.add(sign);
  }

  function buildSkyEscalator(scene, world) {
    addSkyBackdrop(scene, "#93c5fd");
    scene.add(new THREE.HemisphereLight("#f8fafc", "#64748b", 1.25));
    const dir = new THREE.DirectionalLight("#ffffff", 1.0);
    dir.position.set(12, 22, 16);
    scene.add(dir);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#e2e8f0", "#cbd5e1", 8, 8), roughness: 0.3 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const steel = new THREE.MeshStandardMaterial({ color: "#475569", roughness: 0.4, metalness: 0.65 });
    const railMat = new THREE.MeshStandardMaterial({ color: "#111827", roughness: 0.3 });
    const yellowMat = new THREE.MeshBasicMaterial({ color: "#facc15" });
    for (let i = 0; i < 12; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.5, 1.3), steel);
      step.position.set(0, 0.35 + i * 0.55, 5.5 - i * 1.15);
      scene.add(step);
      const line = new THREE.Mesh(new THREE.BoxGeometry(4.82, 0.08, 0.14), yellowMat);
      line.position.set(0, 0.62 + i * 0.55, 6.08 - i * 1.15);
      scene.add(line);
    }
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 16.5), railMat);
      rail.position.set(side * 2.65, 5.2, -0.8);
      rail.rotation.x = 0.44;
      scene.add(rail);
    }
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(8.8, 2.2),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("UP ONLY", "#dc2626", "#ffffff"), fog: false })
    );
    sign.position.set(0, 10.6, -10.5);
    scene.add(sign);
  }

  function buildSkyPodium(scene, world) {
    addSkyBackdrop(scene, "#60a5fa");
    scene.add(new THREE.HemisphereLight("#f8fafc", "#475569", 1.2));
    const sun = new THREE.DirectionalLight("#fff7e0", 1.15);
    sun.position.set(14, 28, 16);
    scene.add(sun);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.75 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const stepMat = new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.6 });
    for (let i = 0; i < 4; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(22, 0.6, 12 - i * 2), stepMat);
      st.position.set(0, 0.3 + i * 0.6, -4.0 - i * 0.5);
      scene.add(st);
    }
    const podium = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.0, 1.8), new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.65 }));
    podium.position.set(0, 3.9, -1.6);
    scene.add(podium);
    const mic = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.2, 8), new THREE.MeshStandardMaterial({ color: "#111827" }));
    mic.position.set(0, 5.7, -1.2);
    scene.add(mic);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.0, 2.8),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("CITY HALL", "#1e3a8a", "#ffffff"), fog: false })
    );
    sign.position.set(0, 10.6, -10.0);
    scene.add(sign);
  }

  function buildSkyRooftop(scene, world) {
    addSkyBackdrop(scene, "#fb923c");
    scene.add(new THREE.HemisphereLight("#ffedd5", "#7c2d12", 1.15));
    const sun = new THREE.DirectionalLight("#fde68a", 1.35);
    sun.position.set(-18, 22, 16);
    sun.castShadow = true;
    scene.add(sun);

    const deck = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#334155", "#475569", 8, 8), roughness: 0.55 })
    );
    deck.rotation.x = -Math.PI / 2;
    deck.receiveShadow = true;
    scene.add(deck);

    const house = new THREE.Mesh(new THREE.BoxGeometry(11.5, 10.5, 6.5), new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.6 }));
    house.position.set(0, 5.25, -10.5);
    scene.add(house);
    const door = new THREE.Mesh(new THREE.BoxGeometry(5.6, 7.2, 0.6), new THREE.MeshStandardMaterial({ color: "#f59e0b", metalness: 0.72, roughness: 0.3 }));
    door.position.set(0, 3.6, -7.1);
    scene.add(door);
    const tapeMat = new THREE.MeshBasicMaterial({ color: "#ef4444" });
    const tape1 = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.52, 0.25), tapeMat);
    tape1.position.set(0, 4.0, -6.75);
    tape1.rotation.z = 0.42;
    scene.add(tape1);
    const tape2 = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.52, 0.25), tapeMat);
    tape2.position.set(0, 4.0, -6.75);
    tape2.rotation.z = -0.42;
    scene.add(tape2);

    const brokenSign = new THREE.Mesh(
      new THREE.PlaneGeometry(10.5, 2.5),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("OUT OF ORDER", "#991b1b", "#fef08a"), fog: false })
    );
    brokenSign.position.set(0, 9.2, -7.0);
    scene.add(brokenSign);

    const f50 = new THREE.Mesh(
      new THREE.PlaneGeometry(7.6, 2.2),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("FLOOR 50", "#0f172a", "#38bdf8"), fog: false })
    );
    f50.position.set(0, 12.6, -7.0);
    scene.add(f50);
    addAmbientParticles(scene, world, 80, 26, 16, 26, "#fde68a", 0.2, 0.4);
  }

  // ===== FRAMEBLOX V2 — DETAILED CROWDED WORLDS ("The Glass Dome") =====
  function addTimberHouse(scene, x, z, w, h, d, plasterHex, roofHex, nightLit, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY || 0;
    const wallTex = window.FBTextures.makeTimberWallTexture(plasterHex, "#4b3222", nightLit);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.78 })
    );
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const roofTex = window.FBTextures.makeRoofTileTexture(roofHex, "rgba(0,0,0,0.34)");
    const roofGeom = new THREE.ConeGeometry(Math.max(w, d) * 0.78, h * 0.58, 4);
    roofGeom.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(roofGeom, new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.82 }));
    roof.scale.set(w / Math.max(w, d) * 1.08, 1.0, d / Math.max(w, d) * 1.08);
    roof.position.y = h + h * 0.28;
    roof.castShadow = true;
    g.add(roof);

    // Chimney
    const chim = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 2.2, 1.1),
      new THREE.MeshStandardMaterial({ color: "#64748b", roughness: 0.85 })
    );
    chim.position.set(w * 0.24, h + h * 0.36, -d * 0.2);
    g.add(chim);

    scene.add(g);
    return g;
  }

  function addVillageCrowd(scene, world, positions) {
    // Lightweight varied villagers (distinct jackets, hair, skins) with gentle idle bob!
    const shirts = ["#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0f766e", "#db2777", "#334155", "#ca8a04"];
    const skins = ["#f2cba5", "#e8be96", "#d6a47c", "#f5d3b3", "#b87a52"];
    const hairs = ["#3c2618", "#1f2937", "#7c2d12", "#92400e", "#d6d3d1"];
    const pants = ["#1e293b", "#3f3f46", "#334155", "#451a03"];
    const crowd = [];
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      const sc = (p.scale || 1.0) * (0.86 + hash(i * 3.7) * 0.22);
      const vg = new THREE.Group();
      vg.position.set(p.x, p.y || 0, p.z);
      vg.rotation.y = p.yaw !== undefined ? p.yaw : (hash(i * 9.1) - 0.5) * 1.4;
      vg.scale.setScalar(sc);

      const legs = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 1.9, 0.85),
        new THREE.MeshStandardMaterial({ color: pants[i % pants.length], roughness: 0.7 })
      );
      legs.position.y = 0.95;
      vg.add(legs);

      const torso = new THREE.Mesh(
        new THREE.BoxGeometry(1.85, 1.9, 0.95),
        new THREE.MeshStandardMaterial({
          map: window.FBTextures.makeClothingTexture(i % 2 === 0 ? "villager" : "hoodie", shirts[i % shirts.length], "#f8fafc", "#1e293b"),
          roughness: 0.6,
        })
      );
      torso.position.y = 2.85;
      vg.add(torso);

      const arms = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 1.65, 0.82),
        new THREE.MeshStandardMaterial({ color: shirts[i % shirts.length], roughness: 0.6 })
      );
      arms.position.y = 2.95;
      vg.add(arms);

      const head = new THREE.Mesh(
        new THREE.BoxGeometry(1.24, 1.24, 1.24),
        new THREE.MeshStandardMaterial({ color: skins[i % skins.length], roughness: 0.5 })
      );
      head.position.y = 4.42;
      vg.add(head);

      const hair = new THREE.Mesh(
        new THREE.BoxGeometry(1.36, 0.44, 1.36),
        new THREE.MeshStandardMaterial({ color: hairs[i % hairs.length], roughness: 0.75 })
      );
      hair.position.set(0, 4.98, -0.04);
      vg.add(hair);

      scene.add(vg);
      crowd.push({ group: vg, baseY: p.y || 0, phase: i * 0.9, baseYaw: vg.rotation.y });
    }
    world.crowd = (world.crowd || []).concat(crowd);
  }

  function addStringLights(scene, zStart, zEnd, spanX, heightY, count) {
    const cordMat = new THREE.MeshBasicMaterial({ color: "#1f2937" });
    const bulbMat = new THREE.MeshBasicMaterial({ color: "#ffe596", fog: false });
    for (let i = 0; i < count; i++) {
      const z = lerp(zStart, zEnd, i / Math.max(1, count - 1));
      const wire = new THREE.Mesh(new THREE.BoxGeometry(spanX * 2, 0.08, 0.08), cordMat);
      wire.position.set(0, heightY, z);
      scene.add(wire);
      for (let b = -4; b <= 4; b++) {
        const bx = (b / 4) * (spanX * 0.88);
        const sag = Math.cos((b / 4) * Math.PI * 0.5) * 0.85;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), bulbMat);
        bulb.position.set(bx, heightY - (0.9 - sag) - 0.1, z);
        scene.add(bulb);
      }
    }
  }

  function addMeadowDetails(scene, count, minR, maxR) {
    const bladeMat = new THREE.MeshStandardMaterial({ color: "#4ade80", roughness: 0.85 });
    const flowerCols = ["#f43f5e", "#facc15", "#e879f9", "#ffffff"];
    for (let i = 0; i < count; i++) {
      const ang = hash(i * 4.7) * Math.PI * 2;
      const r = minR + hash(i * 8.3) * (maxR - minR);
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r - 12;
      if (i % 3 === 0) {
        const fl = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.45, 0.32),
          new THREE.MeshBasicMaterial({ color: flowerCols[i % flowerCols.length] })
        );
        fl.position.set(x, 0.22, z);
        scene.add(fl);
      } else {
        const tuft = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.72, 0.28), bladeMat);
        tuft.position.set(x, 0.36, z);
        tuft.rotation.z = (hash(i * 2.3) - 0.5) * 0.4;
        scene.add(tuft);
      }
    }
  }

  function buildDomeSquare(scene, world) {
    const T = window.FBTextures;
    scene.add(T.makeSkyDome("#1d6fe0", "#6bb6ff", "#e8f5ff"));
    scene.fog = new THREE.FogExp2("#cde8ff", 0.0042);

    scene.add(new THREE.HemisphereLight("#eaf6ff", "#4d9e38", 0.85));
    const sun = new THREE.DirectionalLight("#fff2cc", 1.55);
    sun.position.set(28, 48, 26);
    sun.castShadow = true;
    scene.add(sun);

    // Rich meadow ground
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(120, 48),
      new THREE.MeshStandardMaterial({ map: makeStudTexture("#5cd13b", "#4ab82f", 28, 28, "rgba(0,0,0,0.08)"), roughness: 0.88 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Giant curved hex-glass dome wall surrounding the entire valley!
    const domeWall = new THREE.Mesh(
      new THREE.CylinderGeometry(84, 88, 76, 40, 1, true),
      new THREE.MeshStandardMaterial({
        map: T.makeGlassDomeTexture(14, 3, false),
        transparent: true,
        opacity: 0.78,
        side: THREE.BackSide,
        roughness: 0.2,
        metalness: 0.35,
      })
    );
    domeWall.position.set(0, 36, -18);
    scene.add(domeWall);

    // Massive concrete foundation ring at dome base
    const baseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(85, 86, 9, 40, 1, true),
      new THREE.MeshStandardMaterial({ map: T.makeConcreteRibTexture(16, 1, false), side: THREE.BackSide, roughness: 0.85 })
    );
    baseRing.position.set(0, 4.5, -18);
    scene.add(baseRing);

    // Iconic stone clock/bell tower rising above the village!
    const towerMat = new THREE.MeshStandardMaterial({ map: T.makeBrickTexture(2, 6), roughness: 0.8 });
    const steeple = new THREE.Mesh(new THREE.BoxGeometry(5.8, 26, 5.8), towerMat);
    steeple.position.set(-14, 13, -44);
    scene.add(steeple);
    const spire = new THREE.Mesh(
      new THREE.ConeGeometry(4.4, 10.5, 4),
      new THREE.MeshStandardMaterial({ color: "#0f766e", roughness: 0.45 })
    );
    spire.rotation.y = Math.PI / 4;
    spire.position.set(-14, 31.2, -44);
    scene.add(spire);

    // Dense ring of 26 colorful European half-timbered houses!
    const plasters = ["#f5efe2", "#e8eef5", "#f6e7e0", "#ebe3d5"];
    const roofs = ["#b03a2e", "#1f4e79", "#5c4033", "#8c2f39", "#375a4f"];
    for (let i = 0; i < 24; i++) {
      const ang = Math.PI * 0.12 + (i / 23) * Math.PI * 0.76; // arc behind village
      const r = 34 + (i % 3) * 11;
      const hx = Math.cos(ang) * r * 1.15;
      const hz = -Math.sin(ang) * r - 12;
      addTimberHouse(
        scene, hx, hz,
        7.4 + (i % 3) * 1.8, 7.2 + (i % 2) * 3.0, 6.8 + (i % 2) * 1.6,
        plasters[i % plasters.length], roofs[i % roofs.length], false,
        ang - Math.PI / 2
      );
      if (i % 2 === 0) addBlockyTree(scene, hx * 0.84, hz + 6.0, 0.85 + (i % 3) * 0.2);
    }

    // Lush fluffy clouds outside the dome
    const cloudMat = new THREE.MeshBasicMaterial({ color: "#ffffff", fog: false });
    for (let i = 0; i < 10; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(16 + (i % 3) * 6, 4.2, 7), cloudMat);
      c.position.set(-48 + i * 11, 50 + (i % 3) * 7, -68 - (i % 2) * 14);
      scene.add(c);
    }

    addMeadowDetails(scene, 75, 7, 36);

    // 32 living varied villagers gathered around the town meadow!
    const crowdPos = [];
    for (let i = 0; i < 32; i++) {
      const ang = Math.PI * 0.15 + (i / 31) * Math.PI * 0.70;
      const r = 10.5 + (i % 4) * 5.2;
      crowdPos.push({ x: Math.cos(ang) * r * 1.1, z: -Math.sin(ang) * r - 4, yaw: Math.PI * 0.5 - ang });
    }
    addVillageCrowd(scene, world, crowdPos);
  }

  function buildDomeMarket(scene, world, isNight) {
    const T = window.FBTextures;
    scene.add(isNight ? T.makeSkyDome("#020512", "#070d26", "#0f1b42") : T.makeSkyDome("#2575e6", "#78c0ff", "#e0f2fe"));
    scene.fog = new THREE.FogExp2(isNight ? "#060a1e" : "#c8e6ff", isNight ? 0.022 : 0.008);

    if (isNight) {
      scene.add(new THREE.HemisphereLight("#283e75", "#090814", 0.30));
      const moon = new THREE.DirectionalLight("#80aaff", 0.28);
      moon.position.set(-14, 30, 12);
      scene.add(moon);
      // Soft cool face-rim so hero stays crisp in deep moody night
      const heroRim = new THREE.PointLight("#9cc3ff", 0.9, 14);
      heroRim.position.set(0, 6.2, 6.0);
      scene.add(heroRim);
    } else {
      scene.add(new THREE.HemisphereLight("#eff8ff", "#64748b", 0.92));
      const sun = new THREE.DirectionalLight("#fff2cc", 1.48);
      sun.position.set(16, 36, 18);
      sun.castShadow = true;
      scene.add(sun);
    }

    // Textured cobblestone alley with real bump depth!
    const cobble = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 92),
      new THREE.MeshStandardMaterial({
        map: T.makeCobblestoneTexture(3, 14, false),
        bumpMap: T.makeCobblestoneTexture(3, 14, true),
        bumpScale: 0.35,
        roughness: 0.72,
      })
    );
    cobble.rotation.x = -Math.PI / 2;
    cobble.position.z = -20;
    cobble.receiveShadow = true;
    scene.add(cobble);

    // Narrow canyon of tall European timber houses + colorful striped market awnings!
    const awnCols = [["#eab308", "#ffffff"], ["#dc2626", "#ffffff"], ["#2563eb", "#ffffff"], ["#16a34a", "#ffffff"]];
    const plasters = ["#f4efe4", "#e7ecf5", "#f5e4da"];
    const roofs = ["#991b1b", "#1e3a8a", "#451a03"];
    for (let i = 0; i < 6; i++) {
      const z = 8 - i * 11;
      for (const side of [-1, 1]) {
        addTimberHouse(scene, side * 10.6, z, 8.6, 12.5 + (i % 2) * 3.5, 10.0, plasters[(i + (side > 0 ? 1 : 0)) % 3], roofs[i % 3], isNight, side > 0 ? Math.PI : 0);
        const awn = new THREE.Mesh(
          new THREE.BoxGeometry(3.2, 0.35, 6.2),
          new THREE.MeshStandardMaterial({ map: T.makeAwningTexture(awnCols[(i + (side > 0 ? 1 : 0)) % 4][0], awnCols[(i + (side > 0 ? 1 : 0)) % 4][1]), roughness: 0.7 })
        );
        awn.position.set(side * 5.2, 4.4, z);
        awn.rotation.z = side * 0.32;
        scene.add(awn);
        if (isNight && i < 4) {
          const glow = new THREE.PointLight("#ffae42", 1.35, 13);
          glow.position.set(side * 4.6, 6.0, z);
          scene.add(glow);
        }
      }
    }

    // Looming glass dome wall visible at the end of the alley!
    const domeEnd = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 68),
      new THREE.MeshStandardMaterial({ map: T.makeGlassDomeTexture(6, 4, false), transparent: true, opacity: isNight ? 0.45 : 0.75 })
    );
    domeEnd.position.set(0, 30, -56);
    scene.add(domeEnd);

    addStringLights(scene, 6, -34, 6.2, 10.4, 7);

    // Bustling market crowd strolling through alley!
    const crowdPos = [];
    for (let i = 0; i < 16; i++) {
      crowdPos.push({
        x: (i % 2 === 0 ? -1 : 1) * (2.6 + (i % 3) * 0.9),
        z: -4 - i * 2.2,
        yaw: i % 2 === 0 ? 0.2 : Math.PI - 0.2,
      });
    }
    addVillageCrowd(scene, world, crowdPos);
  }

  function buildDomeBell(scene, world) {
    const T = window.FBTextures;
    scene.add(T.makeSkyDome("#2575e6", "#7cc3ff", "#e8f5ff"));
    scene.add(new THREE.HemisphereLight("#eef6ff", "#94a3b8", 1.2));
    const sun = new THREE.DirectionalLight("#fff7dc", 1.35);
    sun.position.set(16, 28, 18);
    scene.add(sun);

    const brickMat = new THREE.MeshStandardMaterial({ map: T.makeBrickTexture(3, 3), roughness: 0.75 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.7 });
    // Stone arch frame
    for (const sx of [-6.0, 6.0]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(2.6, 16, 3.0), brickMat);
      col.position.set(sx, 8, -2);
      scene.add(col);
    }
    const topArch = new THREE.Mesh(new THREE.BoxGeometry(15.2, 3.2, 3.2), brickMat);
    topArch.position.set(0, 15.8, -2);
    scene.add(topArch);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.9, 1.0), new THREE.MeshStandardMaterial({ color: "#5e3c25" }));
    beam.position.set(0, 12.6, -2);
    scene.add(beam);

    // Balustrade pillars at bottom
    for (let bx = -4.5; bx <= 4.5; bx += 1.5) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 3.2, 10), stoneMat);
      p.position.set(bx, 1.6, 0.2);
      scene.add(p);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.65, 1.1), stoneMat);
    rail.position.set(0, 3.3, 0.2);
    scene.add(rail);

    // Giant gleaming golden bronze bell!
    const bellPivot = new THREE.Group();
    bellPivot.position.set(0, 12.6, -2);
    const bellMat = new THREE.MeshStandardMaterial({ color: "#f59e0b", roughness: 0.24, metalness: 0.78 });
    const bellBody = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 3.4, 5.2, 24), bellMat);
    bellBody.position.y = -3.4;
    bellPivot.add(bellBody);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(3.35, 0.35, 12, 28), bellMat);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = -5.9;
    bellPivot.add(lip);
    const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 12), new THREE.MeshStandardMaterial({ color: "#78350f", metalness: 0.7 }));
    clapper.position.y = -6.2;
    bellPivot.add(clapper);
    scene.add(bellPivot);
    world.bellPivot = bellPivot;
  }

  function buildDomeMemorial(scene, world) {
    const T = window.FBTextures;
    scene.background = new THREE.Color("#141226");
    scene.fog = new THREE.FogExp2("#1a1632", 0.025);
    scene.add(new THREE.HemisphereLight("#6d5fa8", "#1c1220", 0.8));

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 20),
      new THREE.MeshStandardMaterial({ map: T.makeCobblestoneTexture(4, 4, false), roughness: 0.7 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(24, 16, 1.2),
      new THREE.MeshStandardMaterial({ map: T.makeBrickTexture(5, 3), roughness: 0.82 })
    );
    wall.position.set(0, 8, -4.5);
    scene.add(wall);

    // Memorial ledge + flickering warm candles!
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(16, 1.2, 2.2), new THREE.MeshStandardMaterial({ color: "#475569", roughness: 0.7 }));
    ledge.position.set(0, 2.2, -3.2);
    scene.add(ledge);

    const candles = [];
    for (const cx of [-4.2, -2.0, 0.2, 2.2, 4.1]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.9 + hash(cx) * 0.6, 10), new THREE.MeshStandardMaterial({ color: "#fef3c7" }));
      c.position.set(cx, 3.25, -2.7);
      scene.add(c);
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), new THREE.MeshBasicMaterial({ color: "#ffbd4a", fog: false }));
      fl.position.set(cx, 3.9 + hash(cx) * 0.4, -2.7);
      scene.add(fl);
      candles.push(fl);
    }
    const candleLight = new THREE.PointLight("#ffaa3d", 3.6, 20);
    candleLight.position.set(0, 4.6, -1.6);
    scene.add(candleLight);
    world.candleLight = candleLight;
    world.candles = candles;

    // 3 Framed memorial portraits (center one = missing Dad/Leader!)
    const portraits = [
      { x: -3.8, y: 6.4, tex: T.makePortraitTexture("#ecc39b", "#1e3a8a", "#3c2618", false) },
      { x: 0.0, y: 7.4, tex: T.makePortraitTexture("#e8be96", "#ea580c", "#2c1b12", true) },
      { x: 3.8, y: 6.4, tex: T.makePortraitTexture("#d6a47c", "#0f766e", "#1f2937", false) },
    ];
    for (const p of portraits) {
      const frame = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 3.8), new THREE.MeshBasicMaterial({ map: p.tex, fog: false }));
      frame.position.set(p.x, p.y, -3.82);
      scene.add(frame);
    }
    // Green memorial wreath
    const wreath = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.34, 10, 20), new THREE.MeshStandardMaterial({ color: "#15803d", roughness: 0.8 }));
    wreath.position.set(0, 10.6, -3.75);
    scene.add(wreath);
  }

  function buildDomeClimb(scene, world) {
    const T = window.FBTextures;
    scene.add(T.makeSkyDome("#07102a", "#172554", "#3b82f6"));
    scene.fog = new THREE.FogExp2("#15234c", 0.008);
    scene.add(new THREE.HemisphereLight("#93c5fd", "#0f172a", 1.1));
    const rim = new THREE.DirectionalLight("#fde68a", 0.85);
    rim.position.set(16, 22, 18);
    scene.add(rim);

    // Massive curved ribbed dome glass wall right behind the ladder!
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 96),
      new THREE.MeshStandardMaterial({ map: T.makeGlassDomeTexture(8, 10, false), transparent: true, opacity: 0.82 })
    );
    wall.position.set(0, 24, -6.5);
    scene.add(wall);

    // Tall sturdy yellow/brass watchtower climbing ladder
    const railMat = new THREE.MeshStandardMaterial({ color: "#eab308", metalness: 0.65, roughness: 0.32 });
    for (const rx of [-1.45, 1.45]) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 68, 10), railMat);
      r.position.set(rx, 24, -2.5);
      scene.add(r);
    }
    for (let ry = -4; ry < 56; ry += 1.65) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.0, 8), railMat);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, ry, -2.5);
      scene.add(rung);
    }

    // Billowing night clouds floating past
    const cMat = new THREE.MeshBasicMaterial({ color: "#cbd5e1", transparent: true, opacity: 0.85 });
    for (let i = 0; i < 18; i++) {
      const cx = (hash(i * 5.7) - 0.5) * 44;
      const cy = -8 + i * 3.2;
      const cz = -9 - hash(i * 2.1) * 14;
      const cl = new THREE.Mesh(new THREE.BoxGeometry(10 + (i % 3) * 5, 3.2, 5.5), cMat);
      cl.position.set(cx, cy, cz);
      scene.add(cl);
    }
    addAmbientParticles(scene, world, 120, 26, 40, 22, "#e0f2fe", 0.22, -2.2);
  }

  function buildDomeOverlook(scene, world, crackedMode) {
    const T = window.FBTextures;
    // Breathtaking golden-hour sunset gradient sky!
    scene.add(T.makeSkyDome("#3b5bdb", "#f59e0b", "#ffe3b3"));
    scene.fog = new THREE.FogExp2("#f6b26b", 0.0045);

    scene.add(new THREE.HemisphereLight("#fff1d6", "#1e3a8a", 0.90));
    const sun = new THREE.DirectionalLight("#ffcf70", 1.65);
    sun.position.set(-24, 18, -32);
    sun.castShadow = true;
    scene.add(sun);

    // Golden sun disk low on horizon
    const sunDisk = new THREE.Mesh(
      new THREE.CircleGeometry(14, 32),
      new THREE.MeshBasicMaterial({ color: "#fff3b0", fog: false })
    );
    sunDisk.position.set(-22, 16, -120);
    scene.add(sunDisk);

    // Vast shimmering ocean/cloud sea stretching to horizon!
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(340, 340),
      new THREE.MeshStandardMaterial({
        map: T.makeWaterTexture(20, 20),
        color: "#2b7dc4",
        roughness: 0.22,
        metalness: 0.35,
      })
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -10.0, -50);
    scene.add(sea);
    world.oceanSea = sea;

    // Concrete cracked dome rim platform where hero stands!
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(28, 3.0, 14),
      new THREE.MeshStandardMaterial({ map: T.makeConcreteRibTexture(4, 2, Boolean(crackedMode)), roughness: 0.78 })
    );
    rim.position.set(0, -1.5, 0);
    rim.receiveShadow = true;
    scene.add(rim);

    if (crackedMode) {
      const glassCrack = new THREE.Mesh(
        new THREE.PlaneGeometry(24, 12),
        new THREE.MeshBasicMaterial({ map: T.makeGlassDomeTexture(2, 1, true), transparent: true, opacity: 0.92 })
      );
      glassCrack.rotation.x = -Math.PI / 2;
      glassCrack.position.set(0, 0.08, -1.2);
      scene.add(glassCrack);
    }

    // Dozens of lit skyscrapers poking out of the flooded horizon + floating rooftop camps!
    for (let i = 0; i < 20; i++) {
      const tx = -78 + (i % 10) * 17 + (hash(i * 4.3) - 0.5) * 6;
      const tz = -34 - Math.floor(i / 10) * 32 - hash(i * 2.7) * 18;
      const th = 22 + hash(i * 8.1) * 44;
      const tw = 7.5 + (i % 3) * 2.8;
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(tw, th, tw),
        new THREE.MeshStandardMaterial({ map: T.makeSkyscraperWindowTexture("#334155", "#ffe59c", i), roughness: 0.45, metalness: 0.2 })
      );
      b.position.set(tx, -10 + th * 0.5, tz);
      scene.add(b);
    }

    // Tiny survivor crowds on nearby rooftop
    addVillageCrowd(scene, world, [
      { x: -10.5, y: 0.0, z: -2.5, yaw: 0.4, scale: 0.9 },
      { x: 10.2, y: 0.0, z: -2.8, yaw: -0.4, scale: 0.9 },
      { x: -8.2, y: 0.0, z: -4.6, yaw: 0.2, scale: 0.88 },
      { x: 8.6, y: 0.0, z: -4.2, yaw: -0.3, scale: 0.88 },
    ]);

    // Approaching orange rescue boat / skiff silhouette
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.0, 11.5), new THREE.MeshStandardMaterial({ color: "#ea580c", roughness: 0.45 }));
    hull.position.y = 0.8;
    boat.add(hull);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 4.4), new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.5 }));
    cabin.position.set(0, 2.6, -1.8);
    boat.add(cabin);
    boat.position.set(-14, -9.2, -18);
    scene.add(boat);
    world.boat = boat;

    addAmbientParticles(scene, world, 100, 38, 18, 42, crackedMode ? "#e0f2fe" : "#fef08a", 0.22, crackedMode ? 1.8 : 0.4);
  }

  // ===== THE ZERO COMPASS (twist_30s — Detailed Classroom + Breakable Door) =====
  function buildCompassClassroom(scene, world, broken) {
    const T = window.FBTextures;
    scene.background = new THREE.Color("#dbeafe");
    scene.fog = new THREE.FogExp2("#dbeafe", 0.008);
    scene.add(new THREE.HemisphereLight("#ffffff", "#94a3b8", 1.05));
    const sun = new THREE.DirectionalLight("#fff6d6", 1.4);
    sun.position.set(-18, 28, 18);
    sun.castShadow = true;
    scene.add(sun);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 32),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#e2e8f0", "#cbd5e1", 7, 7), roughness: 0.45 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: "#f8f5ec", roughness: 0.85 });
    const trimMat = new THREE.MeshStandardMaterial({ color: "#475569", roughness: 0.65 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(30, 14, 0.8), wallMat);
    backWall.position.set(0, 7, -11);
    scene.add(backWall);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.8, 14, 32), wallMat);
    leftWall.position.set(-14, 7, 0);
    scene.add(leftWall);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.8, 14, 32), wallMat);
    rightWall.position.set(14, 7, 0);
    scene.add(rightWall);

    // Tall bright windows on left wall looking out to blue sky
    for (const wz of [-5, 1, 7]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 6.2), new THREE.MeshBasicMaterial({ color: "#7dd3fc", fog: false }));
      win.rotation.y = Math.PI / 2;
      win.position.set(-13.5, 7.2, wz);
      scene.add(win);
    }

    // Crisp chalkboard front banner
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(11.4, 4.4),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("RANKING DAY", "#1b4332", "#f8fafc"), fog: false })
    );
    board.position.set(2.2, 8.2, -10.5);
    scene.add(board);

    // Doorway on right-back OR splintered smashed open door!
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(5.6, 8.4, 0.9), trimMat);
    doorFrame.position.set(-7.2, 4.2, -10.5);
    scene.add(doorFrame);
    if (broken) {
      // Dark hallway void + smashed fallen wooden door!
      const voidBox = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 7.6), new THREE.MeshBasicMaterial({ color: "#0f172a", fog: false }));
      voidBox.position.set(-7.2, 3.8, -10.0);
      scene.add(voidBox);
      const fallen = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.35, 7.0), new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.8 }));
      fallen.position.set(-6.5, 0.25, -6.2);
      fallen.rotation.y = 0.35;
      scene.add(fallen);
      // Splinters scattered
      for (let i = 0; i < 8; i++) {
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.2, 1.4), new THREE.MeshStandardMaterial({ color: "#92400e" }));
        sp.position.set(-7.2 + (hash(i * 3.1) - 0.5) * 6.5, 0.15, -7.2 + hash(i * 5.7) * 5.0);
        sp.rotation.y = hash(i * 2.2) * 3.14;
        scene.add(sp);
      }
    } else {
      const door = new THREE.Mesh(new THREE.BoxGeometry(4.6, 7.6, 0.5), new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.72 }));
      door.position.set(-7.2, 3.8, -10.2);
      scene.add(door);
    }

    // Student desks in neat rows (one tilted when smashed!)
    const woodMat = new THREE.MeshStandardMaterial({ color: "#b47b44", roughness: 0.7 });
    const legMat = new THREE.MeshStandardMaterial({ color: "#334155", metalness: 0.5, roughness: 0.5 });
    const deskCoords = [[-6.5, -2.5], [6.5, -2.5], [-6.5, 3.0], [6.5, 3.0]];
    for (let i = 0; i < deskCoords.length; i++) {
      const [dx, dz] = deskCoords[i];
      const dg = new THREE.Group();
      dg.position.set(dx, 0, dz);
      if (broken && i === 0) {
        dg.rotation.z = -0.32;
        dg.position.x -= 1.2;
      }
      const top = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.35, 2.4), woodMat);
      top.position.y = 2.1;
      top.castShadow = true;
      dg.add(top);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.0, 1.8), legMat);
      leg.position.y = 1.0;
      dg.add(leg);
      scene.add(dg);
    }

    // Classmate crowd lining the sides so the room feels packed!
    addVillageCrowd(scene, world, [
      { x: -6.5, y: 0, z: -4.1, yaw: 0.1, scale: 0.92 },
      { x: 6.5, y: 0, z: -4.1, yaw: -0.1, scale: 0.92 },
      { x: -9.8, y: 0, z: 1.5, yaw: 0.6, scale: 0.90 },
      { x: 9.8, y: 0, z: 1.5, yaw: -0.6, scale: 0.90 },
    ]);
    addAmbientParticles(scene, world, broken ? 90 : 35, 22, 10, 18, broken ? "#e2e8f0" : "#fef9c3", 0.18, 0.4);
  }

  // ===== MIDNIGHT CHOP (comedy_drop — Hotel Alley, Bakery, Disco Rooftop) =====
  function buildChopAlley(scene, world) {
    const T = window.FBTextures;
    scene.add(T.makeSkyDome("#04081c", "#0f172a", "#1e1b4b"));
    scene.fog = new THREE.FogExp2("#0b1026", 0.016);
    scene.add(new THREE.HemisphereLight("#4c5c9c", "#12101e", 0.45));
    const lamp = new THREE.PointLight("#fde047", 2.8, 22);
    lamp.position.set(0, 8.5, 4.0);
    scene.add(lamp);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(32, 36),
      new THREE.MeshStandardMaterial({ map: T.makeCobblestoneTexture(5, 6, false), bumpMap: T.makeCobblestoneTexture(5, 6, true), bumpScale: 0.3, roughness: 0.7 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Tall Quiet Hotel facade with purple-lit manager window!
    const hotel = new THREE.Mesh(
      new THREE.BoxGeometry(24, 22, 6),
      new THREE.MeshStandardMaterial({ map: T.makeBrickTexture(6, 5), color: "#94a3b8", roughness: 0.75 })
    );
    hotel.position.set(0, 11, -11);
    scene.add(hotel);
    const hotelSign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.6, 2.8),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("QUIET HOTEL", "#1e1b4b", "#facc15"), fog: false })
    );
    hotelSign.position.set(0, 12.2, -7.9);
    scene.add(hotelSign);
    const clock4 = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 2.0),
      new THREE.MeshBasicMaterial({ map: makeClockTexture("4:00"), fog: false })
    );
    clock4.position.set(-7.5, 9.2, -7.9);
    scene.add(clock4);
    const mgrWin = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.6), new THREE.MeshBasicMaterial({ color: "#a855f7", fog: false }));
    mgrWin.position.set(6.2, 6.2, -7.9);
    scene.add(mgrWin);

    // Wooden butcher cutting block table in center!
    const table = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.2, 2.4), new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.72 }));
    table.position.set(0, 1.1, -0.5);
    scene.add(table);
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.28, 1.8), new THREE.MeshStandardMaterial({ color: "#f5deb3", roughness: 0.65 }));
    board.position.set(0, 2.34, -0.5);
    scene.add(board);

    addStringLights(scene, 4, -8, 10, 10.5, 4);
    addAmbientParticles(scene, world, 60, 18, 12, 16, "#fef08a", 0.16, 0.5);
  }

  function buildChopBakery(scene, world) {
    scene.background = new THREE.Color("#fff3db");
    scene.fog = new THREE.FogExp2("#fff3db", 0.01);
    scene.add(new THREE.HemisphereLight("#fffbeb", "#d97706", 1.1));
    const lamp = new THREE.PointLight("#fde68a", 2.5, 28);
    lamp.position.set(0, 9.2, 2.0);
    scene.add(lamp);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshStandardMaterial({ map: makeCheckeredTexture("#f5deb3", "#d2a679", 6, 6), roughness: 0.6 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const back = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 1), new THREE.MeshStandardMaterial({ color: "#fef3c7" }));
    back.position.set(0, 7, -8.5);
    scene.add(back);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(14, 2.6, 2.6), new THREE.MeshStandardMaterial({ color: "#b45309" }));
    counter.position.set(0, 1.3, -2.5);
    scene.add(counter);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(9.6, 2.8),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("BAKERY", "#7c2d12", "#fde047"), fog: false })
    );
    sign.position.set(0, 8.6, -7.8);
    scene.add(sign);
  }

  function buildChopRooftop(scene, world) {
    const T = window.FBTextures;
    scene.add(T.makeSkyDome("#0b0724", "#2e1065", "#7e22ce"));
    scene.fog = new THREE.FogExp2("#1e1040", 0.012);
    scene.add(new THREE.HemisphereLight("#e879f9", "#3b82f6", 1.15));

    // Glowing checkered disco dance floor!
    const deck = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshStandardMaterial({
        map: makeCheckeredTexture("#ec4899", "#38bdf8", 8, 8),
        emissive: new THREE.Color("#a855f7"),
        emissiveIntensity: 0.25,
        roughness: 0.25,
      })
    );
    deck.rotation.x = -Math.PI / 2;
    scene.add(deck);

    // Spinning disco ball overhead!
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 16, 16),
      new THREE.MeshStandardMaterial({ color: "#f8fafc", metalness: 0.92, roughness: 0.12 })
    );
    ball.position.set(0, 11.2, -3.5);
    scene.add(ball);
    world.discoBall = ball;

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.6, 2.8),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("ROOFTOP 4AM", "#0f172a", "#f472b6"), fog: false })
    );
    sign.position.set(0, 9.2, -12.0);
    scene.add(sign);

    // Packed rooftop party crowd!
    const crowdPos = [];
    for (let i = 0; i < 18; i++) {
      const ang = Math.PI * 0.15 + (i / 17) * Math.PI * 0.7;
      const r = 8.5 + (i % 3) * 3.0;
      crowdPos.push({ x: Math.cos(ang) * r, z: -Math.sin(ang) * r - 1.5, yaw: Math.PI * 0.5 - ang });
    }
    addVillageCrowd(scene, world, crowdPos);
    addAmbientParticles(scene, world, 90, 24, 14, 24, "#fde047", 0.24, 0.7);
  }

  // ===== THE GLASS DOME PART 2 (Flooded Village & Rescue Skiff) =====
  function buildDomeFloodedSquare(scene, world) {
    buildDomeSquare(scene, world);
    const T = window.FBTextures;
    // Cracked roaring glass wall + surging blue floodwater across town meadow!
    const flood = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({ map: T.makeWaterTexture(18, 18), color: "#0284c7", roughness: 0.22, transparent: true, opacity: 0.88 })
    );
    flood.rotation.x = -Math.PI / 2;
    flood.position.set(0, 2.2, -18);
    scene.add(flood);
    world.oceanSea = flood;

    const crackWall = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 72),
      new THREE.MeshBasicMaterial({ map: T.makeGlassDomeTexture(6, 4, true), transparent: true, opacity: 0.85 })
    );
    crackWall.position.set(0, 34, -56);
    scene.add(crackWall);
    addAmbientParticles(scene, world, 150, 36, 20, 42, "#e0f2fe", 0.28, -2.5);
  }

  function ensureScene(theme) {
    const key = theme || state.defaultTheme || "scary_hallway";
    if (!state.scenes[key]) {
      const scene = new THREE.Scene();
      const world = {};
      if (key === "compass_classroom") {
        buildCompassClassroom(scene, world, false);
      } else if (key === "compass_classroom_broken") {
        buildCompassClassroom(scene, world, true);
      } else if (key === "chop_alley") {
        buildChopAlley(scene, world);
      } else if (key === "chop_bakery") {
        buildChopBakery(scene, world);
      } else if (key === "chop_rooftop") {
        buildChopRooftop(scene, world);
      } else if (key === "dome_flooded_square") {
        buildDomeFloodedSquare(scene, world);
      } else if (key === "dome_square") {
        buildDomeSquare(scene, world);
      } else if (key === "dome_market") {
        buildDomeMarket(scene, world, false);
      } else if (key === "dome_market_night") {
        buildDomeMarket(scene, world, true);
      } else if (key === "dome_bell") {
        buildDomeBell(scene, world);
      } else if (key === "dome_memorial") {
        buildDomeMemorial(scene, world);
      } else if (key === "dome_climb") {
        buildDomeClimb(scene, world);
      } else if (key === "dome_overlook") {
        buildDomeOverlook(scene, world, false);
      } else if (key === "dome_crack") {
        buildDomeOverlook(scene, world, true);
      } else if (key === "sky_lobby") {
        buildSkyLobby(scene, world);
      } else if (key === "sky_stairwell") {
        buildSkyStairwell(scene, world);
      } else if (key === "sky_elevator") {
        buildSkyElevator(scene, world);
      } else if (key === "sky_office") {
        buildSkyOffice(scene, world);
      } else if (key === "sky_cafe") {
        buildSkyCafe(scene, world);
      } else if (key === "sky_escalator") {
        buildSkyEscalator(scene, world);
      } else if (key === "sky_podium") {
        buildSkyPodium(scene, world);
      } else if (key === "sky_rooftop") {
        buildSkyRooftop(scene, world);
      } else if (key === "huss_town") {
        buildHussTownBase(scene, world, { moneyStreet: false, rainCount: 16 });
      } else if (key === "huss_street_rain") {
        buildHussTownBase(scene, world, { moneyStreet: true, rainCount: 54, hasCar: false });
      } else if (key === "huss_flooded") {
        buildHussTownBase(scene, world, { moneyStreet: true, flooded: true, rainCount: 58, hasCar: false });
      } else if (key === "huss_bedroom") {
        buildHussBedroom(scene, world);
      } else if (key === "obby_neon") {
        buildObbyNeon(scene, world);
      } else if (key === "lava_tower") {
        buildLavaTower(scene, world);
      } else if (key === "school_classroom") {
        buildSchoolClassroom(scene, world);
      } else if (key === "brookhaven_day") {
        buildBrookhavenDay(scene, world);
      } else if (key === "brookhaven_street") {
        buildBrookhavenStreet(scene, world);
      } else {
        buildScaryHallway(scene, world);
      }
      state.scenes[key] = scene;
      state.worlds[key] = world;
    }

    if (state.activeTheme !== key) {
      const targetScene = state.scenes[key];
      for (const id of Object.keys(state.actorsById)) {
        targetScene.add(state.actorsById[id].root);
      }
      if (state.flashlight) {
        targetScene.add(state.flashlight);
        targetScene.add(state.flashlightTarget);
      }
      state.activeTheme = key;
    }
    return { scene: state.scenes[key], world: state.worlds[key], theme: key };
  }

  function findSegmentInfoAt(t) {
    const segs = state.segments;
    if (!segs || segs.length === 0) {
      return { seg: { index: 0, start: 0, end: state.duration, camera: "front_dolly", action: "walk", face: "happy" }, idx: 0 };
    }
    for (let i = 0; i < segs.length; i++) {
      if (t >= segs[i].start && t < segs[i].end) return { seg: segs[i], idx: i };
    }
    return { seg: segs[segs.length - 1], idx: segs.length - 1 };
  }

  function animateAvatar(av, action, t, localT) {
    const sp = state.animSpeed || 1.0;
    const ts = t * sp;
    av.root.rotation.set(0, 0, 0);
    av.torso.rotation.set(0, 0, 0);
    av.headPivot.rotation.set(0, 0, 0);
    av.leftArmPivot.rotation.set(0, 0, 0);
    av.rightArmPivot.rotation.set(0, 0, 0);
    av.leftLegPivot.rotation.set(0, 0, 0);
    av.rightLegPivot.rotation.set(0, 0, 0);
    if (av.phoneGroup) av.phoneGroup.visible = false;
    if (av.radioGroup) av.radioGroup.visible = false;
    if (av.compassGroup) av.compassGroup.visible = false;
    if (av.knifeGroup) av.knifeGroup.visible = false;

    if (action === "show_compass_silver" || action === "show_compass_gold") {
      av.rightArmPivot.rotation.x = -1.65;
      av.rightArmPivot.rotation.z = -0.15;
      av.headPivot.rotation.x = 0.22;
      if (av.compassGroup) {
        av.compassGroup.visible = true;
        av.compassRim.material.color.set(action === "show_compass_gold" ? "#facc15" : "#cbd5e1");
        av.compassNeedle.rotation.z = action === "show_compass_gold" ? 0.0 : t * 14.0;
      }
    } else if (action === "chop_fast") {
      const cyc = ts * 20.0;
      av.rightArmPivot.rotation.x = -1.55 + Math.sin(cyc) * 0.65;
      av.leftArmPivot.rotation.x = -1.25 - Math.sin(cyc) * 0.22;
      av.root.position.y = Math.abs(Math.sin(cyc)) * 0.14;
      if (av.knifeGroup) av.knifeGroup.visible = true;
    } else if (action === "hold_radio") {
      av.rightArmPivot.rotation.x = -1.72;
      av.rightArmPivot.rotation.z = -0.18;
      av.leftArmPivot.rotation.z = -0.10;
      av.headPivot.rotation.y = Math.sin(ts * 1.8) * 0.14;
      if (av.radioGroup) av.radioGroup.visible = true;
    } else if (action === "climb_ladder") {
      const cyc = ts * 6.5;
      av.leftArmPivot.rotation.x = -2.35 + Math.sin(cyc) * 0.72;
      av.rightArmPivot.rotation.x = -2.35 - Math.sin(cyc) * 0.72;
      av.leftLegPivot.rotation.x = -0.45 - Math.sin(cyc) * 0.52;
      av.rightLegPivot.rotation.x = -0.45 + Math.sin(cyc) * 0.52;
      av.root.position.y = Math.abs(Math.sin(cyc)) * 0.25;
      av.root.rotation.y = Math.PI;
    } else if (action === "brace_crack") {
      av.root.position.y = -0.25;
      av.torso.rotation.x = 0.22;
      av.leftArmPivot.rotation.x = -1.1;
      av.leftArmPivot.rotation.z = -0.65;
      av.rightArmPivot.rotation.x = -1.1;
      av.rightArmPivot.rotation.z = 0.65;
      av.headPivot.rotation.x = 0.35;
    } else if (action === "stair_huss") {
      const cyc = ts * 13.5;
      av.leftLegPivot.rotation.x = Math.sin(cyc) * 1.15;
      av.rightLegPivot.rotation.x = -Math.sin(cyc) * 1.15;
      av.leftArmPivot.rotation.x = -Math.sin(cyc) * 1.2;
      av.rightArmPivot.rotation.x = Math.sin(cyc) * 1.2;
      av.root.position.y = Math.abs(Math.sin(cyc)) * 0.58;
      av.root.rotation.x = 0.24;
    } else if (action === "film_phone") {
      av.rightArmPivot.rotation.x = -1.65;
      av.rightArmPivot.rotation.z = -0.08;
      av.leftArmPivot.rotation.z = -0.14;
      av.headPivot.rotation.y = Math.sin(ts * 2.0) * 0.14;
      if (av.phoneGroup) av.phoneGroup.visible = true;
    } else if (action === "lean_yell") {
      av.root.rotation.x = 0.22;
      av.rightArmPivot.rotation.x = -2.4 + Math.sin(ts * 12.0) * 0.4;
      av.leftArmPivot.rotation.x = -0.9;
      av.headPivot.rotation.z = Math.sin(ts * 9.0) * 0.12;
    } else if (action === "lunge_huss") {
      const cyc = ts * 9.0;
      av.leftLegPivot.rotation.x = -0.85 * Math.abs(Math.sin(cyc));
      av.rightLegPivot.rotation.x = 0.72 * Math.abs(Math.sin(cyc));
      av.leftArmPivot.rotation.x = -1.8 + Math.sin(cyc) * 0.6;
      av.rightArmPivot.rotation.x = -1.8 - Math.sin(cyc) * 0.6;
      av.root.position.y = Math.abs(Math.sin(cyc)) * 0.42;
    } else if (action === "tie_headband") {
      av.leftArmPivot.rotation.x = -2.3;
      av.rightArmPivot.rotation.x = -2.3;
      av.leftArmPivot.rotation.z = 0.55;
      av.rightArmPivot.rotation.z = -0.55;
      av.headPivot.rotation.x = 0.16;
    } else if (action === "kneel") {
      av.root.position.y = -0.78;
      av.leftLegPivot.rotation.x = -1.35;
      av.rightLegPivot.rotation.x = 1.05;
      av.torso.rotation.x = 0.28;
      av.headPivot.rotation.x = 0.32;
      av.leftArmPivot.rotation.x = -0.35;
      av.rightArmPivot.rotation.x = -0.35;
    } else if (action === "stand_phone") {
      av.rightArmPivot.rotation.x = -1.05;
      av.leftArmPivot.rotation.x = -0.85;
      av.headPivot.rotation.x = 0.34;
    } else if (action === "run") {
      const cyc = ts * 11.5;
      av.leftLegPivot.rotation.x = Math.sin(cyc) * 0.95;
      av.rightLegPivot.rotation.x = -Math.sin(cyc) * 0.95;
      av.leftArmPivot.rotation.x = -Math.sin(cyc) * 0.95;
      av.rightArmPivot.rotation.x = Math.sin(cyc) * 0.95;
      av.root.position.y = Math.abs(Math.sin(cyc)) * 0.34;
      av.root.rotation.x = 0.14;
    } else if (action === "panic") {
      const cyc = ts * 14.0;
      av.leftArmPivot.rotation.x = -2.6 + Math.sin(cyc) * 0.38;
      av.rightArmPivot.rotation.x = -2.6 - Math.sin(cyc) * 0.38;
      av.leftArmPivot.rotation.z = -0.35;
      av.rightArmPivot.rotation.z = 0.35;
      av.leftLegPivot.rotation.x = Math.sin(cyc * 0.8) * 0.4;
      av.rightLegPivot.rotation.x = -Math.sin(cyc * 0.8) * 0.4;
      av.headPivot.rotation.y = Math.sin(ts * 9.0) * 0.38;
      av.root.position.y = Math.abs(Math.sin(cyc)) * 0.18;
    } else if (action === "wave") {
      av.rightArmPivot.rotation.x = -2.5;
      av.rightArmPivot.rotation.z = 0.45 + Math.sin(ts * 8.0) * 0.35;
      av.leftArmPivot.rotation.z = -0.12;
      av.headPivot.rotation.y = Math.sin(ts * 2.5) * 0.15;
    } else if (action === "jump") {
      const hop = Math.abs(Math.sin(ts * 3.8));
      av.root.position.y = hop * 2.2;
      av.leftArmPivot.rotation.x = -1.2 - hop * 1.1;
      av.rightArmPivot.rotation.x = -1.2 - hop * 1.1;
      av.leftLegPivot.rotation.x = -0.35 * hop;
      av.rightLegPivot.rotation.x = 0.35 * hop;
    } else if (action === "stalk") {
      const cyc = ts * 4.2;
      av.leftLegPivot.rotation.x = Math.sin(cyc) * 0.45;
      av.rightLegPivot.rotation.x = -Math.sin(cyc) * 0.45;
      av.leftArmPivot.rotation.x = -1.15;
      av.rightArmPivot.rotation.x = -1.15;
      av.headPivot.rotation.z = Math.sin(ts * 1.6) * 0.18;
      av.root.position.y = Math.abs(Math.sin(cyc)) * 0.08;
    } else if (action === "look_back") {
      av.headPivot.rotation.y = Math.sin(smoothstep(0, 0.5, localT) * Math.PI * 0.5) * 1.35;
      av.torso.rotation.y = 0.35;
      av.leftArmPivot.rotation.x = -0.5;
      av.rightArmPivot.rotation.x = -0.2;
    } else if (action === "point") {
      av.rightArmPivot.rotation.x = -1.5;
      av.rightArmPivot.rotation.z = -0.15;
      av.headPivot.rotation.y = Math.sin(ts * 2.2) * 0.16;
    } else if (action === "jump_joy") {
      const hop = Math.abs(Math.sin(ts * 6.5));
      av.root.position.y = hop * 2.1;
      av.leftArmPivot.rotation.x = -2.35 + hop * 0.35;
      av.rightArmPivot.rotation.x = -2.35 + hop * 0.35;
      av.leftArmPivot.rotation.z = -0.25;
      av.rightArmPivot.rotation.z = 0.25;
      av.leftLegPivot.rotation.x = -0.28 * hop;
      av.rightLegPivot.rotation.x = 0.28 * hop;
    } else if (action === "hug_right") {
      av.leftArmPivot.rotation.x = -1.35;
      av.rightArmPivot.rotation.x = -1.45;
      av.leftArmPivot.rotation.z = 0.35;
      av.rightArmPivot.rotation.z = -0.35;
      av.root.rotation.x = 0.14;
      av.root.rotation.y = 0.5;
    } else if (action === "hug_left") {
      av.leftArmPivot.rotation.x = -1.35;
      av.rightArmPivot.rotation.x = -1.45;
      av.leftArmPivot.rotation.z = 0.35;
      av.rightArmPivot.rotation.z = -0.35;
      av.root.rotation.x = 0.14;
      av.root.rotation.y = -0.5;
    } else if (action === "flail_floor") {
      // Face-down comedic flailing on a sea of cash!
      av.root.rotation.x = Math.PI / 2;
      av.root.position.y = 0.72;
      av.leftArmPivot.rotation.x = Math.sin(ts * 12.0) * 0.7;
      av.rightArmPivot.rotation.x = -Math.sin(ts * 12.0) * 0.7;
      av.leftLegPivot.rotation.x = -Math.sin(ts * 10.5) * 0.55;
      av.rightLegPivot.rotation.x = Math.sin(ts * 10.5) * 0.55;
    } else if (action === "angry_wave") {
      av.leftArmPivot.rotation.x = -2.7 + Math.sin(ts * 13.0) * 0.35;
      av.rightArmPivot.rotation.x = -2.7 - Math.sin(ts * 13.0) * 0.35;
      av.headPivot.rotation.z = Math.sin(ts * 8.0) * 0.16;
    } else {
      const cyc = ts * 5.0;
      av.leftLegPivot.rotation.x = Math.sin(cyc) * 0.48;
      av.rightLegPivot.rotation.x = -Math.sin(cyc) * 0.48;
      av.leftArmPivot.rotation.x = -Math.sin(cyc) * 0.40;
      av.rightArmPivot.rotation.x = Math.sin(cyc) * 0.40;
      av.root.position.y = Math.abs(Math.sin(cyc)) * 0.10;
      av.headPivot.rotation.y = Math.sin(ts * 1.4) * 0.12;
    }
  }

  function setActorFace(actor, expr) {
    if (actor.isShadow) return;
    if (state.lastFaces[actor.id] !== expr) {
      actor.setFace(expr);
      state.lastFaces[actor.id] = expr;
    }
  }

  function projectHeadToScreen(actor, extraY) {
    const pos = new THREE.Vector3();
    actor.root.getWorldPosition(pos);
    pos.y += (extraY || 5.85) * actor.scale;
    pos.project(state.camera);
    if (pos.z > 1 || pos.z < -1) return null;
    const x = (pos.x * 0.5 + 0.5) * state.width;
    const y = (-pos.y * 0.5 + 0.5) * state.height;
    return { x, y };
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function updateWorldOverlays(seg, localT) {
    const html = [];
    const activeBubbleText = seg.bubble || "";
    const activeBubbleActor = seg.bubble_actor || (seg.speaker && seg.speaker !== "narrator" ? seg.speaker : "player");

    for (const id of Object.keys(state.actorsById)) {
      const actor = state.actorsById[id];
      if (!actor.root.visible) continue;
      if (state.showNametags && actor.name) {
        const pt = projectHeadToScreen(actor, 5.78);
        if (pt && pt.x > 40 && pt.x < state.width - 40 && pt.y > 80 && pt.y < state.height - 260) {
          const cls = actor.isShadow ? "nametag shadow-tag" : "nametag";
          html.push(`<div class="${cls}" style="left:${pt.x.toFixed(1)}px;top:${pt.y.toFixed(1)}px;">${escapeHtml(actor.name)}</div>`);
        }
      }
      if (activeBubbleText && (activeBubbleActor === id || (activeBubbleActor === "npc" && actor.isShadow) || (activeBubbleActor === "entity" && actor.isShadow))) {
        const pt = projectHeadToScreen(actor, 6.72);
        if (pt) {
          const clampedX = clamp(pt.x, 235, state.width - 235);
          const clampedY = clamp(pt.y, 260, state.height - 520);
          const popScale = localT < 0.14 ? lerp(0.7, 1.04, localT / 0.14) : 1.0;
          const bCls = actor.isShadow ? "bubble entity-bubble" : "bubble";
          html.push(
            `<div class="${bCls}" style="left:${clampedX.toFixed(1)}px;top:${clampedY.toFixed(1)}px;transform:translate(-50%,-100%) scale(${popScale.toFixed(3)});">${escapeHtml(activeBubbleText)}</div>`
          );
        }
      }
    }
    state.uiWorldEl.innerHTML = html.join("");
  }

  function updateChatBox(segIdx) {
    if (!state.showChatBox) {
      state.chatEl.style.opacity = "0";
      return;
    }
    const lines = [];
    for (let i = 0; i <= segIdx; i++) {
      const s = state.segments[i];
      if (!s || !s.chat) continue;
      if (typeof s.chat === "string") {
        lines.push(`<div class="chat-line chat-sys">${escapeHtml(s.chat)}</div>`);
      } else {
        const col = s.chat.color || "#6ee2ff";
        lines.push(
          `<div class="chat-line"><span class="chat-user" style="color:${escapeHtml(col)};">[${escapeHtml(s.chat.user || "System")}]</span>${escapeHtml(s.chat.text || "")}</div>`
        );
      }
    }
    const visible = lines.slice(-3);
    if (visible.length === 0) {
      state.chatEl.style.opacity = "0";
    } else {
      state.chatEl.innerHTML = visible.join("");
      state.chatEl.style.opacity = "1";
    }
  }

  window.initStory = function (cfg) {
    state.width = cfg.width || 1080;
    state.height = cfg.height || 1920;
    state.duration = Math.max(1, cfg.duration || 20);
    state.defaultTheme = cfg.theme || "scary_hallway";
    state.segments = cfg.segments || [];
    state.showChatBox = cfg.show_chat !== false;
    state.showNametags = cfg.show_nametags !== false;
    state.autoCuts = cfg.auto_cuts !== false;
    state.animSpeed = Number(cfg.anim_speed || 1.0);
    state.propType = cfg.prop_type || "dollar";

    const canvas = document.getElementById("stage");
    const glScale = clamp(Number(cfg.gl_scale || 1.0), 0.45, 1.0);
    const glW = Math.max(360, Math.round(state.width * glScale));
    const glH = Math.max(640, Math.round(state.height * glScale));
    canvas.width = glW;
    canvas.height = glH;

    state.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: glScale >= 0.85,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    state.renderer.setPixelRatio(1);
    state.renderer.setSize(glW, glH, false);
    state.renderer.shadowMap.enabled = true;
    state.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    state.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    state.renderer.toneMappingExposure = 1.18;

    state.camera = new THREE.PerspectiveCamera(48, state.width / state.height, 0.1, 220);

    // Optional horror flashlight mounted to player
    state.flashlight = new THREE.SpotLight("#fff7d6", 0, 28, Math.PI / 5.2, 0.45, 1.2);
    state.flashlightTarget = new THREE.Object3D();
    state.flashlight.target = state.flashlightTarget;

    // Main player
    const pCfg = cfg.player || {};
    state.player = createBlockyAvatar({
      id: "player",
      name: pCfg.name || "NoobKing99",
      skin: pCfg.skin || "#f6c945",
      shirt: pCfg.shirt || "#1f88ff",
      pants: pCfg.pants || "#22b14c",
      hair: pCfg.hair || "#3c2618",
      cap: pCfg.cap || null,
      headband: pCfg.headband || null,
      bun: pCfg.bun || false,
      outfit: pCfg.outfit || null,
      outfit_accent: pCfg.outfit_accent || null,
      outfit_secondary: pCfg.outfit_secondary || null,
      sleeve: pCfg.sleeve || null,
      hair_style: pCfg.hair_style || null,
      mustache: Boolean(pCfg.mustache),
      detailedFace: Boolean(pCfg.detailed_face),
      face: pCfg.face || "happy",
      scale: pCfg.scale || 1.0,
    });
    state.actorsById.player = state.player;
    if (pCfg.id) state.actorsById[pCfg.id] = state.player;

    // Optional extra friends
    for (const f of cfg.friends || []) {
      const av = createBlockyAvatar({
        id: f.id || "friend",
        name: f.name || "Maya_Blox",
        skin: f.skin || "#f5cfa0",
        shirt: f.shirt || "#ff5bb2",
        pants: f.pants || "#3a3e5e",
        hair: f.hair || "#4a2a1e",
        cap: f.cap || null,
        headband: f.headband || null,
        bun: f.bun || false,
        outfit: f.outfit || null,
        outfit_accent: f.outfit_accent || null,
        outfit_secondary: f.outfit_secondary || null,
        sleeve: f.sleeve || null,
        hair_style: f.hair_style || null,
        mustache: Boolean(f.mustache),
        detailedFace: Boolean(f.detailed_face),
        face: f.face || "happy",
        scale: f.scale || 0.96,
      });
      av.root.visible = false;
      state.friends[av.id] = av;
      state.actorsById[av.id] = av;
    }

    // Secondary ominous NPC / monster
    const nCfg = cfg.npc || {};
    state.npc = createBlockyAvatar({
      id: "npc",
      name: nCfg.name || "???",
      skin: nCfg.skin || "#09090d",
      shirt: nCfg.shirt || "#120c18",
      pants: nCfg.pants || "#08060c",
      face: nCfg.face || "shadow",
      isShadow: nCfg.isShadow !== undefined ? nCfg.isShadow : true,
      scale: nCfg.scale || 1.26,
    });
    state.npc.root.visible = false;
    state.actorsById.npc = state.npc;

    state.badgeEl = document.getElementById("badge");
    state.flashEl = document.getElementById("flash");
    state.cutFadeEl = document.getElementById("cut-fade");
    state.uiWorldEl = document.getElementById("ui-world");
    state.chatEl = document.getElementById("chatbox");
    state.dialogEl = document.getElementById("roblox-dialog");
    state.dlgTitleEl = document.getElementById("dlg-title");
    state.dlgMsgEl = document.getElementById("dlg-msg");
    state.dlgBtnEl = document.getElementById("dlg-btn");
    state.progressEl = document.getElementById("progress-bar");
    const progWrap = document.getElementById("progress-wrap");
    if (progWrap) progWrap.style.display = cfg.show_progress === false ? "none" : "block";
    const vig = document.getElementById("vignette");
    if (vig) vig.style.display = cfg.show_vignette === false ? "none" : "block";

    state.initialized = true;
    window.renderAt(0);
    return true;
  };

  window.renderAt = function (t) {
    if (!state.initialized) return false;
    const { seg, idx } = findSegmentInfoAt(t);
    const segLen = Math.max(0.2, seg.end - seg.start);
    const localT = clamp((t - seg.start) / segLen, 0, 1);

    const prevTheme = state.activeTheme;
    const { scene, world, theme } = ensureScene(seg.theme || state.defaultTheme);
    const switchedScene = prevTheme && prevTheme !== theme;
    state.lastSceneIndex = idx;

    // Progress bar
    state.progressEl.style.width = `${clamp((t / state.duration) * 100, 0, 100)}%`;

    // Player pose & face
    setActorFace(state.player, seg.face || "happy");
    const action = seg.action || "walk";
    const forwardZ =
      theme === "obby_neon"
        ? 4 - clamp(t / state.duration, 0, 1) * 44
        : 2 - Math.sin(t * 0.25) * 3.0;
    state.player.root.position.x = seg.player_x !== undefined ? seg.player_x : 0;
    state.player.root.position.z = seg.player_z !== undefined ? seg.player_z : forwardZ;
    animateAvatar(state.player, action, t, localT);
    if (seg.player_y !== undefined) state.player.root.position.y += seg.player_y;

    if (theme === "obby_neon" && world.platforms) {
      const plats = world.platforms;
      const pIdx = clamp((4 - state.player.root.position.z) / 8.2, 0, plats.length - 1);
      const i0 = Math.floor(pIdx);
      const i1 = Math.min(plats.length - 1, i0 + 1);
      const frac = pIdx - i0;
      const px = lerp(plats[i0].mesh.position.x, plats[i1].mesh.position.x, frac);
      const py = lerp(plats[i0].baseY, plats[i1].baseY, frac) + 0.65;
      state.player.root.position.x = px;
      state.player.root.position.y += py + Math.sin(frac * Math.PI) * 1.4;
      state.player.root.rotation.y = (seg.camera === "follow_run" || seg.action === "jump") ? Math.PI : 0.14 * Math.sin(t * 0.9);
      for (const p of plats) {
        p.mesh.position.y = p.baseY + Math.sin(t * 1.6 + p.phase) * 0.14;
        if (p.ring) p.ring.rotation.y = t * 1.5 + p.phase;
      }
      if (world.coins) {
        for (const c of world.coins) {
          c.mesh.rotation.z = t * 3.0 + c.phase;
          c.mesh.position.y = c.baseY + Math.sin(t * 2.4 + c.phase) * 0.32;
        }
      }
    } else if (action !== "hug_left" && action !== "hug_right") {
      state.player.root.rotation.y = seg.player_yaw !== undefined ? seg.player_yaw : 0.10 * Math.sin(t * 0.9);
    } else if (seg.player_yaw !== undefined) {
      state.player.root.rotation.y = seg.player_yaw;
    }

    // Optional flashlight cone
    if (seg.flashlight) {
      const pPos = state.player.root.position;
      state.flashlight.intensity = 4.2;
      state.flashlight.position.set(pPos.x + 1.0, pPos.y + 3.4, pPos.z + 1.2);
      state.flashlightTarget.position.set(pPos.x, pPos.y + 2.5, pPos.z - 16);
    } else {
      state.flashlight.intensity = 0;
    }

    // Friends / extra actors
    const actorDirectives = seg.actors || {};
    for (const fid of Object.keys(state.friends)) {
      const fav = state.friends[fid];
      const d = actorDirectives[fid];
      if (!d || d.visible === false) {
        fav.root.visible = false;
        continue;
      }
      fav.root.visible = true;
      fav.root.position.x = d.x !== undefined ? d.x : -2.6;
      fav.root.position.z = d.z !== undefined ? d.z : state.player.root.position.z - 1.2;
      setActorFace(fav, d.face || "happy");
      animateAvatar(fav, d.action || "walk", t + 1.2, localT);
      if (d.y !== undefined) fav.root.position.y += d.y;
      if (d.yaw !== undefined) fav.root.rotation.y = d.yaw;
    }

    // Shadow NPC / stalker
    const showNpc = Boolean(seg.npc);
    state.npc.root.visible = showNpc;
    if (showNpc) {
      const npcStartZ = seg.npc_start_z !== undefined ? seg.npc_start_z : state.player.root.position.z - 22;
      const npcEndZ = seg.npc_end_z !== undefined ? seg.npc_end_z : state.player.root.position.z - 5.2;
      state.npc.root.position.set(
        state.player.root.position.x + (seg.npc_x !== undefined ? seg.npc_x : Math.sin(t * 1.4) * 0.35),
        0,
        lerp(npcStartZ, npcEndZ, smoothstep(0, 1, localT))
      );
      state.npc.root.rotation.y = 0;
      animateAvatar(state.npc, seg.npc_action || "stalk", t, localT);
    }

    // Theme-specific live animations
    if (world.lamps) {
      for (const l of world.lamps) {
        const flicker = 0.72 + 0.28 * Math.sin(t * 19.0 + l.phase) * (hash(Math.floor(t * 10) + l.phase) > 0.18 ? 1 : 0.25);
        l.light.intensity = 2.2 * flicker;
      }
    }
    if (world.portalLight) world.portalLight.intensity = 2.8 + 1.4 * Math.sin(t * 3.5);
    if (world.lava) world.lava.position.y = (theme === "lava_tower" ? -3.4 : -11.0) + Math.sin(t * 1.4) * 0.35;
    if (world.lavaGlow) world.lavaGlow.intensity = 4.0 + Math.sin(t * 4.5) * 1.1;

    // Animated falling/spinning 3D dollar bills!
    if (world.bills) {
      for (const b of world.bills) {
        let yy = (b.by - t * b.sp) % b.maxY;
        if (yy < 0.25) yy += b.maxY;
        b.mesh.position.set(
          b.bx + Math.sin(t * 2.1 + b.rx) * 0.9,
          yy,
          b.bz + Math.cos(t * 1.6 + b.ry) * 0.6
        );
        b.mesh.rotation.set(t * 2.6 + b.rx, t * 3.1 + b.ry, Math.sin(t * 2.0 + b.rx) * 0.6);
      }
    }
    if (world.moneySea) {
      world.moneySea.position.y = 7.1 + Math.sin(t * 1.5) * 0.16;
    }
    if (world.crowd) {
      for (const c of world.crowd) {
        c.group.position.y = c.baseY + Math.abs(Math.sin(t * 1.9 + c.phase)) * 0.08;
        c.group.rotation.y = c.baseYaw + Math.sin(t * 0.9 + c.phase) * 0.16;
      }
    }
    if (world.bellPivot) {
      world.bellPivot.rotation.z = Math.sin(t * 2.1) * 0.24;
    }
    if (world.candleLight) {
      world.candleLight.intensity = 3.2 + Math.sin(t * 11.0) * 0.45 + Math.cos(t * 17.0) * 0.25;
    }
    if (world.oceanSea) {
      world.oceanSea.position.y = (theme === "dome_flooded_square" ? 2.2 : -10.0) + Math.sin(t * 1.4) * 0.26;
    }
    if (world.discoBall) {
      world.discoBall.rotation.y = t * 1.8;
    }
    if (world.boat) {
      world.boat.position.x = lerp(-18, -9.5, clamp(localT, 0, 1));
      world.boat.rotation.z = Math.sin(t * 1.8) * 0.06;
    }
    if (world.elevCar) {
      world.elevCar.position.y = 2.0 + ((t * 1.1) % 14.0);
    }
    if (world.dogs) {
      const showDogs = Boolean(seg.show_dogs);
      for (let i = 0; i < world.dogs.length; i++) {
        const d = world.dogs[i];
        d.group.visible = showDogs;
        if (showDogs) {
          d.group.position.y = d.baseY + Math.abs(Math.sin(t * 9.5 + i * 0.8)) * 0.55;
          d.tail.rotation.y = Math.sin(t * 16.0 + i) * 0.45;
          for (let j = 0; j < d.legs.length; j++) {
            d.legs[j].rotation.x = Math.sin(t * 12.0 + i + (j % 2) * Math.PI) * 0.5;
          }
        }
      }
    }

    if (world.particles && world.particleBase) {
      const arr = world.particles.geometry.attributes.position.array;
      const base = world.particleBase;
      const dy = world.particleDriftY || 0.45;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = base[i] + Math.sin(t * 0.6 + i * 0.1) * 0.35;
        arr[i + 1] = (base[i + 1] + t * dy) % 14.0;
      }
      world.particles.geometry.attributes.position.needsUpdate = true;
    }

    // Camera choreography (framed cleanly for 9:16 + captions below)
    const pPos = state.player.root.position;
    const camMode = seg.camera || "front_dolly";
    let cx = pPos.x;
    let cy = pPos.y + 4.2;
    let cz = pPos.z + 13.8;
    let lx = pPos.x;
    let ly = pPos.y + 2.6;
    let lz = pPos.z;

    if (camMode === "dome_hero_crowd") {
      cx = lerp(-2.2, 2.2, smoothstep(0, 1, localT));
      cy = 4.6;
      cz = 11.4 - localT * 1.4;
      lx = 0.0; ly = 3.8; lz = -4.0;
    } else if (camMode === "dome_wide_up") {
      cx = lerp(-8.0, 8.0, smoothstep(0, 1, localT));
      cy = 6.2;
      cz = 22.0 - localT * 2.5;
      lx = 0.0; ly = 14.0; lz = -42.0;
    } else if (camMode === "market_alley") {
      cx = Math.sin(t * 0.7) * 0.8;
      cy = 4.2;
      cz = 12.5 - localT * 5.2;
      lx = 0.0; ly = 5.4; lz = -34.0;
    } else if (camMode === "bell_closeup") {
      cx = lerp(-2.2, 2.2, smoothstep(0, 1, localT));
      cy = 7.4;
      cz = 11.8 - localT * 1.2;
      lx = 0.0; ly = 8.4; lz = -2.0;
    } else if (camMode === "memorial_pan") {
      cx = lerp(-2.4, 2.4, smoothstep(0, 1, localT));
      cy = 6.2;
      cz = 8.4;
      lx = 0.0; ly = 6.3; lz = -3.8;
    } else if (camMode === "memorial_dad") {
      cx = Math.sin(t * 0.7) * 0.4;
      cy = 7.2;
      cz = 4.6 - localT * 1.1;
      lx = 0.0; ly = 7.4; lz = -3.8;
    } else if (camMode === "climb_up") {
      cx = Math.sin(t * 1.1) * 1.8;
      cy = pPos.y + 4.8;
      cz = 11.5;
      lx = 0.0; ly = pPos.y + 4.0; lz = -2.5;
    } else if (camMode === "sunset_vista") {
      cx = lerp(-14.0, 10.0, smoothstep(0, 1, localT));
      cy = 10.5 - localT * 1.5;
      cz = 16.0;
      lx = 0.0; ly = 1.5; lz = -38.0;
    } else if (camMode === "crack_dramatic") {
      cx = lerp(-2.8, 2.8, localT);
      cy = 3.6;
      cz = 9.8 - localT * 2.2;
      lx = 0.0; ly = 1.8; lz = -2.0;
    } else if (camMode === "hero_closeup") {
      cx = pPos.x + Math.sin(t * 1.0) * 0.55;
      cy = pPos.y + 4.9;
      cz = pPos.z + 7.6 - localT * 0.7;
      lx = pPos.x; ly = pPos.y + 4.4; lz = pPos.z;
    } else if (camMode === "center_closeup") {
      cx = Math.sin(t * 1.0) * 0.65;
      cy = 4.9;
      cz = 9.0 - localT * 0.9;
      lx = 0.0; ly = 4.3; lz = 1.4;
    } else if (camMode === "sky_lobby_wide") {
      cx = lerp(-5.5, -1.5, smoothstep(0, 1, localT));
      cy = 7.4;
      cz = 19.5 - localT * 2.0;
      lx = -2.2; ly = 4.2; lz = -6.5;
    } else if (camMode === "stair_side") {
      cx = pPos.x - 9.2;
      cy = pPos.y + 4.4;
      cz = pPos.z + 7.8;
      lx = pPos.x; ly = pPos.y + 3.2; lz = pPos.z - 2.0;
    } else if (camMode === "stair_race") {
      cx = lerp(-3.8, 0.8, smoothstep(0, 1, localT));
      cy = pPos.y + 5.6;
      cz = pPos.z + 13.8;
      lx = 1.8; ly = pPos.y + 3.0; lz = pPos.z - 1.5;
    } else if (camMode === "elevator_door") {
      cx = Math.sin(t * 1.1) * 0.6;
      cy = 4.7;
      cz = 8.4 - localT * 0.9;
      lx = 0; ly = 4.3; lz = -2.0;
    } else if (camMode === "dogs_ramp") {
      cx = 2.5 + lerp(-2.2, 2.2, localT);
      cy = 3.2;
      cz = 9.2;
      lx = 2.5; ly = 1.4; lz = 0.0;
    } else if (camMode === "rooftop_tape") {
      cx = lerp(-5.0, 5.0, smoothstep(0, 1, localT));
      cy = 6.2;
      cz = 14.0 - localT * 2.0;
      lx = 0; ly = 4.4; lz = -7.0;
    } else if (camMode === "dramatic_zoom") {
      cz = pPos.z + lerp(14.5, 9.8, smoothstep(0, 1, localT));
      cy = pPos.y + lerp(4.5, 4.7, localT);
      cx = pPos.x + Math.sin(t * 0.8) * 0.55;
      ly = pPos.y + 2.8;
    } else if (camMode === "aerial_town") {
      // Sweeping high establishing shot over sunny town
      cx = lerp(-12, 10, smoothstep(0, 1, localT));
      cy = 24 - localT * 3.0;
      cz = 28 - localT * 6.0;
      lx = 0; ly = 2.0; lz = -16;
    } else if (camMode === "overhead_floor") {
      // Overhead comedic floor shot (great for flailing on cash!)
      cx = pPos.x + Math.sin(t * 0.9) * 1.1;
      cy = 10.5;
      cz = pPos.z + 5.2;
      lx = pPos.x; ly = 0.6; lz = pPos.z;
    } else if (camMode === "low_street_bank") {
      // Low dramatic money-paved street leading straight to BANK!
      cx = Math.sin(t * 0.7) * 1.4;
      cy = 3.2;
      cz = 14 - localT * 6.0;
      lx = 0; ly = 4.5; lz = -62;
    } else if (camMode === "rooftop_wide") {
      cx = lerp(-6.0, 6.0, smoothstep(0, 1, localT));
      cy = 15.0;
      cz = 20.0;
      lx = 0; ly = 8.8; lz = -12;
    } else if (camMode === "rooftop_closeup") {
      cx = pPos.x + Math.sin(t * 0.9) * 0.8;
      cy = pPos.y + 4.8;
      cz = pPos.z + 8.6;
      lx = pPos.x; ly = pPos.y + 4.1; lz = pPos.z;
    } else if (camMode === "side_hug") {
      cx = 7.4;
      cy = 3.8;
      cz = pPos.z + 9.4;
      lx = 0; ly = 2.9; lz = pPos.z;
    } else if (camMode === "bedroom_wide") {
      cx = lerp(-1.0, 2.2, localT);
      cy = 5.2;
      cz = 11.2 - localT * 1.6;
      lx = -0.6; ly = 2.8; lz = -3.8;
    } else if (camMode === "orbit") {
      const ang = lerp(-0.55, 0.55, localT);
      cx = pPos.x + Math.sin(ang) * 12.8;
      cz = pPos.z + Math.cos(ang) * 12.8;
      cy = pPos.y + 4.5 + Math.sin(t * 1.1) * 0.35;
    } else if (camMode === "low_angle") {
      cx = pPos.x + Math.sin(t * 0.7) * 1.4;
      cy = pPos.y + 2.4;
      cz = pPos.z + 12.2;
      ly = pPos.y + 3.0;
      lz = showNpc ? state.npc.root.position.z * 0.35 + pPos.z * 0.65 : pPos.z;
    } else if (camMode === "reveal_npc") {
      cx = pPos.x + 3.1;
      cy = pPos.y + 4.7;
      cz = pPos.z + 12.8;
      ly = pPos.y + 2.9;
      lz = showNpc ? lerp(pPos.z, state.npc.root.position.z, 0.55) : pPos.z - 6;
    } else if (camMode === "follow_run") {
      cx = pPos.x + Math.sin(t * 1.3) * 2.2;
      cy = pPos.y + 5.6;
      cz = pPos.z + 13.6;
      ly = pPos.y + 2.9;
      lz = pPos.z - 5.0;
    } else if (camMode === "wide_group") {
      cx = Math.sin(t * 0.6) * 1.6;
      cy = 4.6;
      cz = pPos.z + 15.8;
      lx = 0;
      ly = 2.8;
    } else {
      cx = pPos.x + Math.sin(t * 0.9) * 1.4;
      cy = pPos.y + 4.1;
      cz = pPos.z + 13.4 - localT * 1.6;
    }

    const shakeAmp = Number(seg.shake || 0);
    if (shakeAmp > 0) {
      cx += (Math.sin(t * 53.0) * 0.6 + Math.cos(t * 37.0) * 0.4) * shakeAmp;
      cy += (Math.cos(t * 47.0) * 0.6 + Math.sin(t * 29.0) * 0.4) * shakeAmp;
    }

    // Automatic viral Reels micro-cut / zoom-punch every ~1.4s so no shot sits static
    if (state.autoCuts && segLen > 1.8 && !seg.dialog) {
      const beatSlot = Math.floor((t - seg.start) / 1.4);
      const slotFrac = ((t - seg.start) % 1.4) / 1.4;
      if (beatSlot % 2 === 1) {
        cz -= 2.0; // instant punch-in close-up
        cx += (beatSlot % 4 === 1 ? -0.9 : 0.9);
      }
      // Snappy FOV pop on each micro-cut
      state.camera.fov = 48 + Math.max(0, 1.0 - slotFrac * 5.0) * 5.5;
      state.camera.updateProjectionMatrix();
    } else {
      state.camera.fov = 48;
      state.camera.updateProjectionMatrix();
    }

    state.camera.position.set(cx, cy, cz);
    state.camera.lookAt(lx, ly, lz);
    state.renderer.render(scene, state.camera);

    // Update projected 3D UI overlays (dim when modal dialog takes focus)
    if (seg.dialog) {
      state.uiWorldEl.style.opacity = "0";
      state.chatEl.style.opacity = "0";
    } else {
      state.uiWorldEl.style.opacity = "1";
      updateWorldOverlays(seg, localT);
      updateChatBox(idx);
    }

    // Fake Roblox modal dialog
    if (seg.dialog) {
      const dlgScale = localT < 0.12 ? lerp(0.84, 1.0, localT / 0.12) : 1.0;
      state.dlgTitleEl.textContent = seg.dialog.title || "Disconnected";
      state.dlgMsgEl.textContent = seg.dialog.message || "Error Code: 267";
      state.dlgBtnEl.textContent = seg.dialog.button || "Leave";
      state.dialogEl.className = seg.dialog.danger ? "danger" : "";
      state.dialogEl.style.transform = `translate(-50%, -50%) scale(${dlgScale.toFixed(3)})`;
      state.dialogEl.style.opacity = "1";
    } else {
      state.dialogEl.style.opacity = "0";
    }

    // Dramatic beat flash
    if (seg.flash) {
      const f = clamp(1.0 - (t - seg.start) / 0.42, 0, 1);
      state.flashEl.style.background = seg.flash_color || "#ff2233";
      state.flashEl.style.opacity = `${f * 0.68}`;
    } else {
      state.flashEl.style.opacity = "0";
    }

    // Hard crisp scene cuts by default (only fade if seg.cut_fade is explicitly true)
    if (seg.cut_fade) {
      const cf = clamp(1.0 - (t - seg.start) / 0.25, 0, 1);
      state.cutFadeEl.style.opacity = `${cf * 0.85}`;
    } else {
      state.cutFadeEl.style.opacity = "0";
    }

    // Top status pill badge
    if (seg.badge) {
      state.badgeEl.textContent = seg.badge;
      state.badgeEl.style.opacity = "1";
    } else {
      state.badgeEl.style.opacity = "0";
    }

    return true;
  };

  window.renderFrameJpeg = function (t, quality) {
    window.renderAt(t);
    const canvas = document.getElementById("stage");
    const q = quality || 0.92;
    const fOp = parseFloat(state.flashEl && state.flashEl.style.opacity || "0");
    if (fOp > 0.01) {
      if (!state._compCanvas) {
        state._compCanvas = document.createElement("canvas");
      }
      const cc = state._compCanvas;
      if (cc.width !== canvas.width || cc.height !== canvas.height) {
        cc.width = canvas.width;
        cc.height = canvas.height;
      }
      const ctx = cc.getContext("2d");
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(canvas, 0, 0);
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = clamp(fOp, 0, 1);
      ctx.fillStyle = state.flashEl.style.background || "#ffffff";
      ctx.fillRect(0, 0, cc.width, cc.height);
      ctx.globalAlpha = 1;
      return cc.toDataURL("image/jpeg", q).split(",")[1];
    }
    return canvas.toDataURL("image/jpeg", q).split(",")[1];
  };

  window.getGLRenderer = function () {
    try {
      const gl = state.renderer.getContext();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch (e) {
      return "unknown";
    }
  };
})();
