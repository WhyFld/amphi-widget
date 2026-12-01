// AMPHI Widget Embed Script (standalone paste-a-script loader)
// Perf: Three.js (~580KB) starts downloading in parallel with the config calls,
// the two Supabase lookups run together, and a lightweight CSS coin shows the
// moment we know there's a campaign — so the launcher appears in ~1s instead of
// waiting for the whole 3D engine. MUST stay in sync with the Shopify extension
// loader (amphi-dashboard/extensions/amphi-embed/assets/embed.js).
(function() {
  'use strict';

  // Configuration
  // window.AMPHI_WIDGET_URL lets a host page (e.g. the staging demo) point the
  // coin at a different widget.html; defaults to production.
  const WIDGET_URL = window.AMPHI_WIDGET_URL || (window.location.hostname === 'localhost'
  ? 'http://localhost:3000/widget.html'
  : 'https://widget.getamphi.com/widget.html');

 const scriptTag = document.currentScript || Array.from(document.querySelectorAll('script')).find(s => s.src && s.src.includes('embed.js'));
const urlParams = scriptTag ? new URL(scriptTag.src).searchParams : new URLSearchParams();
const BRAND_ID = window.AMPHI_BRAND_ID || urlParams.get('brand_id') || '3c4b9a71-3aa4-4a9d-b17c-5bedf24b50c2';

  let isMinimized = true;
  let widgetContainer = null;
  let minimizedIcon = null;
  let shouldAutoOpen = false;
  // Set when the visitor submits a response on this page ({brandId, campaignId}).
  let completedHere = null;

  // ---- Coin personalisation (brand-level). Defaults = the classic coin. ----
  const COIN_THEMES = {
    tuxedo:  { face: '#FFFFFF', ink: '#000000' },
    darth:   { face: '#0A0A0A', ink: '#FFFFFF' },
    lime:    { face: '#CCFF66', ink: '#000000' },
    latte:   { face: '#F3ECDD', ink: '#2A2622' },
    cheddar: { face: '#F0A23C', ink: '#241A10' },
    spritz:  { face: '#FF5A3C', ink: '#FFFFFF' },
    ribena:  { face: '#5B2A86', ink: '#FFFFFF' },
    greece:  { face: '#2743C6', ink: '#FFFFFF' },
    dollar:  { face: '#3EA15C', ink: '#FFFFFF' },
    donut:   { face: '#F4C7C3', ink: '#3A1F23' }
  };
  const DEFAULT_COPY = { ft: 'SHARE', fb: 'IDEAS', bt: 'BE', bb: 'HEARD' };
  let coinConfig = null; // { theme, copy } once fetched

  const AMPHI_SB_URL = 'https://puhsbgrublugmqqgvmqd.supabase.co';
  const AMPHI_SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB1aHNiZ3J1Ymx1Z21xcWd2bXFkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAwMTE5MjQsImV4cCI6MjA3NTU4NzkyNH0.tFzNj4RMmgxa2hm_nf0IR1dvedy2u3GST2LmjLeV6WE';

  function cleanWord(w) {
    return (w == null ? '' : String(w)).toUpperCase().slice(0, 8);
  }

  async function fetchCoinConfig() {
    try {
      const r = await fetch(
        `${AMPHI_SB_URL}/rest/v1/brand_coin_config?id=eq.${BRAND_ID}&select=coin_theme,coin_copy,coin_position`,
        { headers: { 'apikey': AMPHI_SB_KEY, 'Authorization': `Bearer ${AMPHI_SB_KEY}` } }
      );
      const rows = await r.json();
      if (rows && rows[0]) return { theme: rows[0].coin_theme, copy: rows[0].coin_copy, position: rows[0].coin_position };
    } catch (e) { /* fall back to defaults */ }
    return null;
  }

  // Check if current campaign is completed
  // Has this browser already responded to this campaign? (per brand + campaign)
  function hasCompleted(campaignId) {
    try { return localStorage.getItem(`amphi_completed_${BRAND_ID}_${campaignId}`) === 'true'; }
    catch (e) { return false; }
  }

  // Remember that this browser has responded, so later page views skip the coin.
  function rememberCompletion(brandId, campaignId) {
    if (!brandId || !campaignId) return;
    try { localStorage.setItem(`amphi_completed_${brandId}_${campaignId}`, 'true'); } catch (e) {}
  }

  // true = don't show the coin (no live campaign, or already responded).
  async function checkCampaignCompletion() {
    try {
      const campaignId = await getActiveCampaignId();
      if (!campaignId) return true;          // No active campaign → don't show
      return hasCompleted(campaignId);
    } catch (error) {
      console.error('AMPHI: Failed to check campaign completion', error);
      return false; // Show icon on error (safer)
    }
  }

  // The brand's live campaign id, or null if none. Throws on network errors.
  async function getActiveCampaignId() {
    {
      // Fetch active campaign for this brand
      const SUPABASE_URL = 'https://puhsbgrublugmqqgvmqd.supabase.co';
      const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB1aHNiZ3J1Ymx1Z21xcWd2bXFkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAwMTE5MjQsImV4cCI6MjA3NTU4NzkyNH0.tFzNj4RMmgxa2hm_nf0IR1dvedy2u3GST2LmjLeV6WE';

      // A campaign only counts as live if it's toggled on, not deleted, AND not
      // past its end date. is_active alone isn't enough — an expired campaign
      // keeps is_active=true (nothing flips it when ends_at passes), so without
      // the ends_at filter the coin would keep showing after a campaign ends.
      const nowIso = new Date().toISOString();
      const response = await fetch(
        `${SUPABASE_URL}/rest/v1/tasks?brand_id=eq.${BRAND_ID}&is_active=eq.true&deleted_at=is.null&or=(ends_at.is.null,ends_at.gt.${encodeURIComponent(nowIso)})&select=id`,
        {
          headers: {
            'apikey': SUPABASE_KEY,
            'Authorization': `Bearer ${SUPABASE_KEY}`
          }
        }
      );

      // A failed request throws, so callers keep their "show on error" behaviour.
      if (!response.ok) throw new Error('tasks request failed: ' + response.status);
      const campaigns = await response.json();
      if (!Array.isArray(campaigns) || campaigns.length === 0) return null;
      return campaigns[0].id;
    }
  }

  // ---------- Three.js loader (starts in parallel with the config fetches) ----------
  let _threePromise = null;
  function loadThree() {
    if (_threePromise) return _threePromise;
    _threePromise = new Promise((resolve, reject) => {
      if (window.THREE) { resolve(window.THREE); return; }
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
      s.onload = () => resolve(window.THREE);
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return _threePromise;
  }

  function ensureStyle() {
    if (document.getElementById('amphi-embed-style')) return;
    const st = document.createElement('style');
    st.id = 'amphi-embed-style';
    st.textContent = '@keyframes amphiCoinPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}';
    document.head.appendChild(st);
  }

  function posToCss(pos) {
    return pos === 'bm'  ? 'bottom: 20px; left: 50%; transform: translateX(-50%);'
         : pos === 'bl'  ? 'bottom: 20px; left: 20px;'
         : pos === 'brr' ? 'bottom: 100px; right: 20px;'
         : 'bottom: 20px; right: 20px;';
  }

function createMinimizedIcon() {
    minimizedIcon = document.createElement('div');
    minimizedIcon.id = 'amphi-minimized-icon';

    // Launcher position (brand-level): br (default), bm (bottom-middle), bl (bottom-left),
    // brr (bottom-right raised — stacks above an existing chat/help widget).
    const pos = (coinConfig && coinConfig.position) || 'br';

    minimizedIcon.style.cssText = `
      position: fixed;
      ${posToCss(pos)}
      width: 90px;
      height: 90px;
      cursor: pointer;
      z-index: 999999;
      filter: drop-shadow(0 3px 9px rgba(0, 0, 0, 0.32));
    `;

    // Theme + copy resolved up-front, shared by the placeholder and the 3D coin.
    const coinTheme = COIN_THEMES[coinConfig && coinConfig.theme] || COIN_THEMES.tuxedo;
    const faceCol = coinTheme.face, inkCol = coinTheme.ink;
    const cc = (coinConfig && coinConfig.copy) || DEFAULT_COPY;
    const FT = cleanWord(cc.ft), FB = cleanWord(cc.fb), BT = cleanWord(cc.bt), BB = cleanWord(cc.bb);

    // Instant placeholder — a flat CSS coin shown immediately so the launcher is
    // visible in ~1s. Replaced by the spinning 3D coin when Three.js is ready.
    ensureStyle();
    const placeholder = document.createElement('div');
    placeholder.className = 'amphi-coin-ph';
    placeholder.style.cssText = 'position:absolute;inset:0;box-sizing:border-box;border-radius:50%;'
      + 'display:flex;flex-direction:column;align-items:center;justify-content:center;'
      + 'background:' + faceCol + ';border:3px solid ' + inkCol + ';color:' + inkCol + ';'
      + 'font-family:Arial,Helvetica,sans-serif;font-weight:800;font-size:13px;line-height:1.05;'
      + 'letter-spacing:.02em;text-align:center;'
      + 'animation:amphiCoinPulse 1.2s ease-in-out infinite;';
    placeholder.innerHTML = '<span>' + FT + '</span><span>' + FB + '</span>';

    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:none;';

    minimizedIcon.appendChild(placeholder);
    minimizedIcon.appendChild(canvas);
    minimizedIcon.title = 'Share & Earn!';
    minimizedIcon.addEventListener('click', openWidget);
    document.body.appendChild(minimizedIcon);

    // Upgrade to the 3D coin once Three.js is ready (already downloading, see init).
    loadThree().then((THREE) => {
      buildCoin(THREE, canvas, faceCol, inkCol, FT, FB, BT, BB);
      canvas.style.display = 'block';
      if (placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
    }).catch(() => { /* Three.js failed to load -> keep the CSS coin */ });
  }

  // Builds the spinning 3D coin into the given canvas. Visual output is identical
  // to the previous inline version; only when it runs has changed.
  function buildCoin(THREE, canvas, faceCol, inkCol, FT, FB, BT, BB) {
    const dpr = window.devicePixelRatio || 1;
    const font = new FontFace('Unica77', 'url(https://widget.getamphi.com/fonts/Unica77LLTT-Bold__1_.ttf)', { weight: '700' });
    font.load().then(loadedFont => { document.fonts.add(loadedFont); });
    const SIZE = 90;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
    camera.position.z = 3;

    const renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      alpha: true,
      antialias: true
    });
    renderer.setSize(SIZE, SIZE);
    renderer.setPixelRatio(dpr);

    const coin = new THREE.Group();

    const bodyGeometry = new THREE.CylinderGeometry(1, 1, 0.3, 64);
    const bodyMaterial = new THREE.MeshBasicMaterial({ color: faceCol });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.rotation.x = Math.PI / 2;
    coin.add(body);

    const ridgeCount = 40;
    for (let i = 0; i < ridgeCount; i++) {
      const angle = (i / ridgeCount) * Math.PI * 2;
      const ridgeGeometry = new THREE.BoxGeometry(0.01, 0.08, 0.32);
      const ridgeMaterial = new THREE.MeshBasicMaterial({ color: inkCol });
      const ridge = new THREE.Mesh(ridgeGeometry, ridgeMaterial);
      ridge.position.x = Math.cos(angle) * 1.04;
      ridge.position.y = Math.sin(angle) * 1.04;
      ridge.position.z = 0;
      ridge.rotation.z = angle;
      coin.add(ridge);
    }

    const drawArcText = (ctx, text, cx, cy, radius, startAngle, isBottom) => {
      const chars = text.split('');
      const fontSize = 72 * dpr;
      ctx.font = `bold ${fontSize}px Unica77, Arial Black, Arial, sans-serif`;
      const totalWidth = chars.reduce((sum, c) => sum + ctx.measureText(c).width, 0);
      const totalAngle = totalWidth / radius;
      let angle = startAngle - totalAngle / 2;
      chars.forEach(char => {
        const charWidth = ctx.measureText(char).width;
        angle += charWidth / 2 / radius;
        ctx.save();
        ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
        ctx.rotate(angle + (isBottom ? -Math.PI / 2 : Math.PI / 2));
        ctx.fillText(char, 0, 0);
        angle += charWidth / 2 / radius;
        ctx.restore();
      });
    };

    const createTextTexture = (topText, bottomText, faceCol, inkCol) => {
      const texCanvas = document.createElement('canvas');
      const texSize = 512 * dpr;
      texCanvas.width = texSize;
      texCanvas.height = texSize;
      const ctx = texCanvas.getContext('2d');
      ctx.fillStyle = faceCol;
      ctx.fillRect(0, 0, texSize, texSize);
      ctx.fillStyle = inkCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cx = texSize / 2;
      const cy = texSize / 2;
      const radius = texSize * 0.33;
      drawArcText(ctx, topText, cx, cy, radius, -Math.PI / 2, false);
      drawArcText(ctx, bottomText.split('').reverse().join(''), cx, cy, radius, Math.PI / 2, true);
      const texture = new THREE.CanvasTexture(texCanvas);
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      return texture;
    };

    const frontGeometry = new THREE.CircleGeometry(1.05, 64);
    const frontMaterial = new THREE.MeshBasicMaterial({ map: createTextTexture(FT, FB, faceCol, inkCol) });
    const front = new THREE.Mesh(frontGeometry, frontMaterial);
    front.position.z = 0.151;
    coin.add(front);

    const backGeometry = new THREE.CircleGeometry(1.05, 64);
    const backMaterial = new THREE.MeshBasicMaterial({ map: createTextTexture(BT, BB, faceCol, inkCol) });
    const back = new THREE.Mesh(backGeometry, backMaterial);
    back.position.z = -0.151;
    back.rotation.y = Math.PI;
    coin.add(back);

    const edgeRingGeometry = new THREE.RingGeometry(1.0, 1.05, 64);
    const frontEdge = new THREE.Mesh(edgeRingGeometry, new THREE.MeshBasicMaterial({ color: inkCol, side: THREE.DoubleSide }));
    frontEdge.position.z = 0.16;
    coin.add(frontEdge);

    const backEdge = new THREE.Mesh(edgeRingGeometry, new THREE.MeshBasicMaterial({ color: inkCol, side: THREE.DoubleSide }));
    backEdge.position.z = -0.16;
    coin.add(backEdge);

    scene.add(coin);

    const light = new THREE.DirectionalLight(0xffffff, 1);
    light.position.set(0, 0, 1);
    scene.add(light);

    let t = 0;
    function animate() {
      requestAnimationFrame(animate);
      t += 0.022;
      // Faster base rotation with a sine wobble on Y and a gentle tilt on X
      coin.rotation.y += 0.015;
      coin.rotation.x = Math.sin(t * 0.7) * 0.18;
      coin.rotation.z = Math.sin(t * 0.4) * 0.08;
      renderer.render(scene, camera);
    }
    animate();
  }

  // Create widget container (iframe)
  function createWidgetContainer() {
    widgetContainer = document.createElement('div');
    widgetContainer.id = 'amphi-widget-container';
    widgetContainer.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      z-index: 9999999;
      display: none;
    `;

    const iframe = document.createElement('iframe');
    iframe.id = 'amphi-widget-iframe';
    // Pass brand ID + coin theme to the widget via URL parameters, so the
    // pop-up's CTA/accents match the coin the shopper just tapped.
    var coinTheme = coinConfig && coinConfig.theme;
    // Cache-buster: browsers (esp. iOS Safari) cache the iframe's widget.html
    // aggressively, so widget.html changes don't reach returning visitors until
    // their cache expires. Appending a version makes each release a new URL, so
    // the popup always loads fresh. Bump WIDGET_VERSION whenever widget.html changes.
    var WIDGET_VERSION = '20261201';
    iframe.src = WIDGET_URL + '?brand=' + BRAND_ID + (coinTheme ? '&theme=' + encodeURIComponent(coinTheme) : '') + '&v=' + WIDGET_VERSION;
    iframe.allow = 'camera *; microphone *; display-capture *; clipboard-write *';
    iframe.style.cssText = `
      width: 100%;
      height: 100%;
      border: none;
      background: transparent;
    `;

    widgetContainer.appendChild(iframe);
    document.body.appendChild(widgetContainer);

    // Listen for messages from iframe
    window.addEventListener('message', handleMessage);
  }

  // Handle messages from widget
  function handleMessage(event) {
    if (!event.data || !event.data.action) return;

    switch(event.data.action) {
      case 'minimize':
        minimizeWidget();
        break;

      case 'maximize':
        openWidget();
        break;

      case 'hide_icon_forever':
        hideIconPermanently(event.data.brandId, event.data.campaignId);
        break;

      case 'campaign_completed':
        // Sent by the pop-up the moment a response is submitted (before the
        // thanks screen), so the coin remembers even if the shopper never taps
        // Done — otherwise the next page draws the coin, then the pop-up hides
        // it a moment later (a visible flicker).
        rememberCompletion(event.data.brandId, event.data.campaignId);
        completedHere = { brandId: event.data.brandId, campaignId: event.data.campaignId };
        break;
    }
  }

  // Open widget
  function openWidget() {
    if (widgetContainer) {
      widgetContainer.style.display = 'block';
      if (minimizedIcon) {
        minimizedIcon.style.display = 'none';
      }
      isMinimized = false;
    }
  }

  // Minimize widget
  function minimizeWidget() {
  // Already responded on this page: closing the pop-up (X) retires the coin
  // too, rather than leaving it to vanish when tapped.
  if (completedHere) {
    hideIconPermanently(completedHere.brandId, completedHere.campaignId);
    return;
  }
  if (widgetContainer) {
    widgetContainer.style.display = 'none';
    if (minimizedIcon) {
      minimizedIcon.style.display = 'flex';
    }
    isMinimized = true;

    // Remember that user dismissed it
    localStorage.setItem('amphi_user_dismissed', 'true');
  }
}

  // Hide icon permanently (campaign completed)
  function hideIconPermanently(brandId, campaignId) {
    // Store completion in localStorage
    const completionKey = `amphi_completed_${brandId}_${campaignId}`;
    localStorage.setItem(completionKey, 'true');

    // Remove icon from DOM
    if (minimizedIcon && minimizedIcon.parentNode) {
      minimizedIcon.parentNode.removeChild(minimizedIcon);
      minimizedIcon = null;
    }

    // Hide widget
    if (widgetContainer) {
      widgetContainer.style.display = 'none';
    }

    console.log('✅ AMPHI: Campaign completed, icon hidden permanently');
  }

  // Auto-open after delay
  function autoOpen() {
  // Check if user has dismissed widget before
  const userDismissed = localStorage.getItem('amphi_user_dismissed');

  if (shouldAutoOpen && !userDismissed) {
    setTimeout(() => {
      if (isMinimized) {
        openWidget();
      }
    }, 3000);
  }
}

  function show() {
    shouldAutoOpen = true;
    createMinimizedIcon();
    createWidgetContainer();
    autoOpen();
  }

  // Initialize
  async function init() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
      return;
    }

    // Start the ~580KB Three.js download NOW, in parallel with the config calls.
    loadThree();

    // window.AMPHI_FORCE_SHOW (used by the staging coin sandbox) renders the coin
    // regardless of campaign/completion state, so the coin can be designed in
    // isolation. Off by default → production behaviour is unchanged.
    // It still respects "already responded": otherwise the coin is drawn, then
    // the pop-up hides it a moment later (a flicker on every refresh).
    if (window.AMPHI_FORCE_SHOW) {
      const [activeId, cfg] = await Promise.all([
        getActiveCampaignId().catch(() => null),   // unknown → still show (sandbox)
        fetchCoinConfig()
      ]);
      coinConfig = cfg;
      if (activeId && hasCompleted(activeId)) {
        console.log('ℹ️ AMPHI: Already responded to this campaign, not showing the coin');
        return;
      }
      show();
      return;
    }

    // Run the campaign check and the coin-config fetch together (not one after
    // the other) so the coin can appear as soon as both return.
    const [isCompleted, cfg] = await Promise.all([checkCampaignCompletion(), fetchCoinConfig()]);
    coinConfig = cfg;

    if (isCompleted) {
      console.log('ℹ️ AMPHI: Campaign already completed or none active, not showing widget');
      return; // Don't create anything
    }

    show();
  }

  init();
})();
