/* The site's motion: the sliding glass menu, sliding highlights and rivers you can light.
   Every page also works without it. */
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const panel = document.getElementById('panel');
  const views = panel.querySelector('.views');
  const triggers = [...document.querySelectorAll('[data-panel]')];
  const header = document.querySelector('header');
  let current = null;
  let anchor = null;
  let pinned = false;
  let timer = 0;

  for (const t of triggers) {
    t.setAttribute('role', 'button');
    t.setAttribute('aria-expanded', 'false');
    t.setAttribute('aria-controls', 'panel');
  }
  // A soft highlight that slides to whichever row the pointer or keyboard is on.
  const highlight = (list, rows) => {
    const hl = document.createElement(list.tagName === 'OL' ? 'li' : 'div');
    hl.className = 'hl';
    hl.setAttribute('aria-hidden', 'true');
    list.prepend(hl);
    const move = (event) => {
      const row = event.target.closest(rows);
      if (!row) return;
      // The first move places the highlight; later moves slide it.
      hl.style.transition = hl.style.opacity === '1' ? '' : 'opacity .2s';
      // A row inside a form is measured through it.
      let top = 0;
      for (let node = row; node && node !== list; node = node.offsetParent) top += node.offsetTop;
      hl.style.transform = `translateY(${top}px)`;
      hl.style.height = `${row.offsetHeight}px`;
      hl.style.opacity = '1';
    };
    list.addEventListener('pointerover', move);
    list.addEventListener('focusin', move);
    list.addEventListener('pointerleave', () => { hl.style.opacity = '0'; });
  };
  for (const view of views.children) {
    [...view.children].forEach((child, i) => child.style.setProperty('--i', i));
    highlight(view, '.item');
  }
  for (const list of document.querySelectorAll('.people:not(.opens)')) highlight(list, 'li:not(.hl)');
  for (const body of document.querySelectorAll('.sheet-body')) [...body.children].forEach((child, i) => child.style.setProperty('--i', i));

  /* A note saves itself: shortly after typing stops, on leaving it, and on leaving the page. */
  for (const form of document.querySelectorAll('form.note')) {
    const box = form.querySelector('textarea');
    const status = form.querySelector('.saved');
    const preview = form.closest('details')?.querySelector('.preview');
    form.querySelector('button').hidden = true;
    let kept = box.value;
    let timer;
    const save = () => {
      clearTimeout(timer);
      const value = box.value;
      if (value === kept) return;
      kept = value;
      fetch(form.action, { method: 'POST', headers: { 'X-Autosave': '1' }, body: new URLSearchParams(new FormData(form)), keepalive: true })
        .then((response) => {
          if (response.status !== 204) throw new Error();
          status.textContent = 'Saved';
          if (preview) preview.textContent = value.length > 90 ? `${value.slice(0, 89)}…` : value;
        })
        .catch(() => {
          kept = null;
          status.textContent = 'Not saved';
          form.querySelector('button').hidden = false;
        });
    };
    box.addEventListener('input', () => { status.textContent = ''; clearTimeout(timer); timer = setTimeout(save, 800); });
    box.addEventListener('blur', save);
    form.closest('details')?.addEventListener('toggle', save);
    addEventListener('pagehide', save);
  }

  /* Rows that open into a short profile: one at a time, closed by the row, a click outside or Esc. */
  const opening = [...document.querySelectorAll('.opens > li > details')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const slide = (row, to, done) => {
    row.running?.cancel();
    const from = row.from ?? row.offsetHeight;
    delete row.from;
    if (calm.matches || from === to) return done?.();
    row.running = row.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 280, easing: 'cubic-bezier(.3,.9,.3,1)' });
    row.running.onfinish = done;
  };
  const shut = (row) => {
    if (!row.open || row.classList.contains('closing')) return;
    row.classList.add('closing');
    slide(row, row.querySelector(':scope > summary').offsetHeight, () => { row.open = false; row.classList.remove('closing'); });
  };
  const unfold = (row) => {
    opening.filter((other) => other !== row).forEach(shut);
    row.from = row.offsetHeight;
    row.running?.cancel();
    row.classList.remove('closing');
    row.open = true;
    slide(row, row.offsetHeight, () => row.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' }));
  };
  for (const row of opening) {
    // Without the script the browser keeps one open by name. Here they close with the same motion.
    row.removeAttribute('name');
    row.querySelector(':scope > summary').addEventListener('click', (e) => {
      e.preventDefault();
      if (row.open && !row.classList.contains('closing')) shut(row);
      else unfold(row);
    });
  }
  addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.opens > li > details, #panel')) opening.forEach(shut);
  });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    for (const row of opening.filter((r) => r.open)) {
      const held = row.contains(document.activeElement);
      shut(row);
      if (held) row.querySelector(':scope > summary').focus();
    }
  });

  // The six boxes of a code: they show what is in the one field, and the sixth digit sends it.
  for (const otp of document.querySelectorAll('.otp')) {
    const input = otp.querySelector('input');
    const digits = [...otp.querySelectorAll('.digit')];
    const form = input.form;
    let sent = '';
    const paint = () => {
      digits.forEach((box, i) => {
        box.textContent = input.value[i] ?? '';
        box.classList.toggle('next', document.activeElement === input && i === Math.min(input.value.length, 5));
      });
    };
    const read = () => {
      const code = input.value.replace(/\D/g, '').slice(0, 6);
      if (code !== input.value) input.value = code;
      paint();
      // Once per code, so that a wrong one is not sent again and again.
      if (code.length === 6 && code !== sent) {
        sent = code;
        form.requestSubmit();
      }
    };
    otp.classList.add('boxed');
    form.classList.add('sends-itself');
    input.addEventListener('input', read);
    for (const type of ['focus', 'blur']) input.addEventListener(type, paint);
    // Typing always carries on from the last digit.
    for (const type of ['click', 'keyup', 'focus']) input.addEventListener(type, () => input.setSelectionRange(input.value.length, input.value.length));
    input.focus();
    read();
  }
  // Another code can be asked for once a minute.
  for (const button of document.querySelectorAll('button[data-wait]')) {
    const label = button.textContent;
    let left = Number(button.dataset.wait);
    const tick = () => {
      button.disabled = left > 0;
      button.textContent = left > 0 ? `${label} in ${left}s` : label;
      if (left-- > 0) setTimeout(tick, 1000);
    };
    tick();
  }

  // Copying an address, and the lists of universities and companies.
  document.addEventListener('click', (event) => {
    const copy = event.target.closest('[data-copy]');
    if (copy) navigator.clipboard.writeText(copy.dataset.copy).then(() => { copy.textContent = 'Copied'; });
    const remove = event.target.closest('.tag .x');
    if (remove) remove.parentElement.remove();
  });
  document.addEventListener('keydown', (event) => {
    const input = event.target.closest('input[data-tags]');
    if (!input || event.key !== 'Enter') return;
    event.preventDefault();
    const value = input.value.trim();
    const list = document.getElementById(input.dataset.tags);
    const added = [...list.querySelectorAll('input')].some((i) => i.value === value);
    if (!value || added) { input.value = ''; return; }
    const tag = document.createElement('span');
    tag.className = 'tag';
    const hidden = document.createElement('input');
    hidden.type = 'hidden'; hidden.name = input.name; hidden.value = value;
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Remove ' + value);
    tag.append(value, hidden, x);
    list.append(tag);
    input.value = '';
  });

  function place(trigger, view) {
    view.classList.add('measure');
    const phone = innerWidth <= 860;
    // Not innerWidth, which counts a scroll bar that the box must not slide under.
    const room = document.documentElement.clientWidth;
    const width = phone ? room - 24 : view.offsetWidth;
    if (phone) view.style.width = `${width}px`;
    else view.style.width = '';
    // Page coordinates, and always the full height of what is inside.
    const top = header.getBoundingClientRect().bottom + scrollY - 8;
    const height = view.offsetHeight;
    view.classList.remove('measure');
    const box = trigger.getBoundingClientRect();
    const left = phone ? 12 : Math.max(12, Math.min(box.left + box.width / 2 - width / 2, room - width - 12));
    Object.assign(panel.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }

  let tidy = 0;
  function open(trigger, pin) {
    clearTimeout(timer);
    clearTimeout(tidy);
    const name = trigger.dataset.panel;
    const view = views.querySelector(`[data-view="${name}"]`);
    pinned = pin || (pinned && current === name);
    const wasOpen = panel.classList.contains('open');
    anchor = trigger;
    triggers.forEach((t) => t.setAttribute('aria-expanded', String(t === trigger)));
    if (current !== name) {
      for (const other of views.children) other.classList.remove('on');
      view.classList.add('on');
      current = name;
    }
    // Slide from where it is when already open; appear in place when it was closed.
    panel.classList.toggle('moving', wasOpen);
    place(trigger, view);
    panel.classList.add('open');
  }

  function close() {
    clearTimeout(timer);
    panel.classList.remove('open', 'moving');
    triggers.forEach((t) => t.setAttribute('aria-expanded', 'false'));
    for (const view of views.children) view.classList.remove('on');
    current = null;
    pinned = false;
    // Once it has faded, stop it holding the page open.
    tidy = setTimeout(() => Object.assign(panel.style, { top: '0px', height: '0px' }), 250);
  }

  // Follow the contents if they change size, for example when the fonts arrive.
  const grown = new ResizeObserver(() => { if (current) place(anchor, views.querySelector(`[data-view="${current}"]`)); });
  for (const view of views.children) grown.observe(view);

  const inside = (node) => panel.contains(node) || triggers.includes(node);
  const closeSoon = () => {
    clearTimeout(timer);
    // Never pull the box away from someone typing in it.
    timer = setTimeout(() => { if (!panel.contains(document.activeElement)) close(); }, 260);
  };

  for (const t of triggers) {
    t.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && t.dataset.hover !== undefined) open(t, false); });
    t.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') closeSoon(); });
    t.addEventListener('click', (e) => {
      e.preventDefault();
      if (current === t.dataset.panel && pinned) return close();
      if (t.dataset.panel === 'signin') return signIn();
      open(t, true);
      // Opened from the keyboard: move into the box.
      if (e.detail === 0) setTimeout(() => views.querySelector('.view.on .item')?.focus({ preventScroll: true }), 60);
    });
    t.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); t.click(); } });
  }
  panel.addEventListener('pointerenter', () => clearTimeout(timer));
  panel.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') closeSoon(); });
  panel.addEventListener('focusout', (e) => { if (e.relatedTarget && !inside(e.relatedTarget)) close(); });
  /* Signing in starts in one place, the box by "Get started" in the header, whatever asked for it. */
  const signInAt = header.querySelector('.actions .pill[data-panel=signin]');
  const headedTo = panel.querySelector('input[name=returnTo]');
  // Where this page's visitor was on the way to.
  const arrivedFor = headedTo?.value;
  function signIn(returnTo = arrivedFor) {
    headedTo.value = returnTo;
    if (header.getBoundingClientRect().bottom < 0) scrollTo(0, 0);
    open(signInAt, true);
    // At once, so that a phone brings up its keyboard.
    views.querySelector('input[type=email]').focus({ preventScroll: true });
  }
  panel.addEventListener('click', (e) => {
    // Anything in a menu that needs an account closes the menu for the sign-in box.
    const link = e.target.closest('a[href^="/signin"]');
    if (!signInAt || !link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    signIn(new URL(link.href).searchParams.get('returnTo') || '/');
  });
  if (document.querySelector('main[data-signin]')) requestAnimationFrame(() => signIn());
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && current) { const a = anchor; close(); a.focus(); } });
  addEventListener('pointerdown', (e) => { if (current && !panel.contains(e.target) && !triggers.some((t) => t.contains(e.target))) close(); });
  addEventListener('resize', () => { if (current) place(anchor, views.querySelector(`[data-view="${current}"]`)); });

  // While the next page is on its way, the button that was pressed shows that it is working.
  // A search takes long enough to also get a line saying what is happening. Nothing
  // covers the box.
  const WAITS = {
    '/people': 'Searching.',
    '/person': 'Gathering their email and background.',
  };
  let waiting = null;
  function wait(control, path, place) {
    control?.classList.add('working');
    control?.setAttribute('aria-busy', 'true');
    waiting = { control };
    if ((path === '/signin' || path === '/remove') && control?.matches('button')) {
      waiting.label = control.textContent;
      control.textContent = 'Sending…';
    }
    if (!WAITS[path]) return;
    const line = document.createElement('p');
    line.className = 'waiting';
    line.setAttribute('role', 'status');
    place.after(line);
    // Filled once it is on the page, so that a screen reader announces it.
    requestAnimationFrame(() => { line.textContent = WAITS[path]; });
    waiting.line = line;
  }
  const arrived = () => {
    if (!waiting) return;
    if (waiting.label) waiting.control.textContent = waiting.label;
    waiting.line?.remove();
    waiting.control?.classList.remove('working');
    waiting.control?.removeAttribute('aria-busy');
    for (const status of document.querySelectorAll('.otp-status')) {
      status.textContent = '';
      status.classList.remove('working');
    }
    waiting = null;
  };
  document.addEventListener('submit', (e) => {
    const path = new URL(e.target.action, location.href).pathname;
    if (e.defaultPrevented || path === '/signout') return;
    // A second press while the first is on its way would pay for the same thing twice.
    if (waiting) return e.preventDefault();
    const control = e.submitter ?? e.target.querySelector('button:not([type=button])');
    // The code page sends itself, so there is often no button being looked at: say it under the boxes.
    const status = e.target.querySelector('.otp-status');
    if (status) {
      status.textContent = 'Checking your code…';
      status.classList.add('working');
    }
    // The line goes right under what was pressed, where it can be seen.
    wait(control, path, control?.closest('.card') ?? e.target);
  });
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href]');
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link.target) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || (url.pathname !== '/people' && url.pathname !== '/person')) return;
    if (waiting) return e.preventDefault();
    wait(link, url.pathname, link.closest('.pager, .people, .row') ?? link);
  });
  // Coming back with the back button must not leave the page waiting.
  addEventListener('pageshow', (e) => { if (e.persisted) arrived(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') arrived(); });

  /* The rivers: they glow where the pointer passes, and a click sends a pulse along them. */
  const stage = document.querySelector('.stage');
  const photo = stage.querySelector('img');
  const water = document.getElementById('water');
  const brand = document.querySelector('.brand');
  let pulseFrom = () => {};
  brand.addEventListener('click', (e) => {
    // On the home screen the logo plays; elsewhere it is the way home.
    if (location.pathname !== '/' || document.querySelector('.sheet')) return;
    e.preventDefault();
    brand.classList.remove('spin');
    void brand.offsetWidth;
    brand.classList.add('spin');
    const box = brand.querySelector('.mark').getBoundingClientRect();
    pulseFrom(box.left + box.width / 2, box.top + box.height / 2);
  });
  function start(frost, rivers) {
    const gl = water.getContext('webgl', { antialias: false });
    if (!gl) return;
    const TRAIL = 14;
    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `
      precision highp float;
      uniform sampler2D photo, rivers, mist; uniform vec2 size, image; uniform float time, scale;
      uniform vec3 trail[${TRAIL}]; uniform vec3 pulses;
      uniform vec4 boxes[2]; uniform vec2 shows;
      float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      vec2 place(vec2 at){
        float cover = max(size.x / image.x, size.y / image.y) * 1.04;
        return (at - size * .5) / (image * cover) + .5;
      }
      vec3 water(vec2 at){ return texture2D(photo, place(at)).rgb; }
      // A pulse: a soft band at its distance along the channels, with a fading wake.
      float pulse(float along, float began){
        float age = time - began;
        if (age < 0. || age > 5.) return 0.;
        float behind = age * 105. - along * 510.;
        float band = behind < 0. ? exp(-behind * behind / 40.) : exp(-behind / 26.);
        return band * (1. - smoothstep(2.6, 5., age)) * (1. - step(.999, along));
      }
      // A clear slab of glass: the picture shows through, softly blurred, and bends in a narrow band
      // inside a thin bright edge, with the colors split a little at the corners.
      vec3 glass(vec3 under, vec2 px, vec2 shift, vec4 box, float show){
        if (show <= 0. || box.z <= 0.) return under;
        vec2 half_ = box.zw * .5, q = px - box.xy - half_;
        float radius = 20.;
        vec2 k = abs(q) - (half_ - radius);
        float d = length(max(k, 0.)) + min(max(k.x, k.y), 0.) - radius;
        if (d > 0.) return under;
        vec2 n = (k.x > 0. && k.y > 0.) ? normalize(k) : (k.x > k.y ? vec2(1., 0.) : vec2(0., 1.));
        n *= sign(q);
        float edge = clamp(1. + d / 16., 0., 1.);
        float corner = smoothstep(.55, 1., abs(q.x) / half_.x) * smoothstep(.4, 1., abs(q.y) / half_.y);
        vec2 bend = n * edge * edge * (30. + 34. * corner);
        vec2 at = px + shift + bend;
        vec2 split = bend * (.08 + .3 * corner);
        vec3 rim = vec3(water(at + split).r, water(at).g, water(at - split).b);
        // Frost: the picture from a small copy of itself, gathered from around the point.
        vec3 soft = vec3(0.);
        for (int x = -2; x <= 1; x++) for (int y = -2; y <= 1; y++) soft += texture2D(mist, place(px + shift + (vec2(x, y) + .5) * 13.)).rgb;
        soft /= 16.;
        // Only as much shade as the words need: dark water stays as it is, a bright river is turned down.
        float lum = dot(soft, vec3(.3, .59, .11));
        vec3 middle = clamp(mix(vec3(lum), soft, 1.25), 0., 1.) * mix(.86, .56, smoothstep(.18, .6, lum)) + vec3(.022, .026, .034);
        vec3 pane = mix(middle, clamp(rim * 1.04 + .015, 0., 1.), smoothstep(.2, .9, edge));
        float lit = max(0., dot(n, vec2(-.6, -.8))), back = max(0., dot(n, vec2(.6, .8)));
        float line = smoothstep(-2., -.8, d);
        pane = mix(pane, vec3(1.), line * (.2 + .6 * lit + .34 * back));
        pane += smoothstep(-7., -1., d) * (.1 * lit + .04 * back);
        // A red and a green fringe just inside the line, where the corners bend the light.
        pane += corner * (smoothstep(-5., -3., d) - smoothstep(-3., -1., d)) * vec3(-.08, .2, .02);
        pane += corner * (smoothstep(-3., -1.5, d) - smoothstep(-1.5, 0., d)) * vec3(.32, -.04, -.04);
        return mix(under, clamp(pane, 0., 1.), show);
      }
      void main(){
        vec2 px = vec2(gl_FragCoord.x, size.y*scale - gl_FragCoord.y) / scale;
        // A slow drift, so the water is never quite still.
        vec2 shift = vec2(sin(px.y * .011 + time * .5) + sin(px.y * .027 - time * .3), cos(px.x * .009 + time * .4)) * 1.3;
        vec3 color = water(px + shift);
        // Light only what is river: r is how much river is here, g, b and a how far each pulse must travel.
        vec4 river = texture2D(rivers, place(px + shift));
        float near = 0.;
        for (int i = 0; i < ${TRAIL}; i++) {
          vec2 from = px - trail[i].xy;
          near = max(near, trail[i].z * exp(-dot(from, from) / 8500.));
        }
        float wave = max(max(pulse(river.g, pulses.x), pulse(river.b, pulses.y)), pulse(river.a, pulses.z));
        float lit = smoothstep(.2, .85, river.r) * min(1., near * .45 + wave * .9);
        color += lit * (1. - color) * (color * .75 + vec3(.04, .2, .17));
        color = glass(color, px, shift, boxes[0], shows.x);
        color = glass(color, px, shift, boxes[1], shows.y);
        color += (hash(gl_FragCoord.xy + fract(time) * 91.) - .5) * .028;
        gl_FragColor = vec4(color, 1.);
      }`));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    const texture = (unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    };
    texture(0);
    texture(1);
    texture(2);
    const at = (name) => gl.getUniformLocation(program, name);
    const u = { size: at('size'), image: at('image'), time: at('time'), scale: at('scale'), trail: at('trail[0]'), pulses: at('pulses'), boxes: at('boxes[0]'), shows: at('shows') };
    gl.uniform1i(at('photo'), 0);
    gl.uniform1i(at('rivers'), 1);
    gl.uniform1i(at('mist'), 2);

    // The glass boxes on the page. Each frame the shader draws them, then each copies its own piece.
    const panes = [...document.querySelectorAll('.lensed')].slice(0, 2).map((el) => ({ el, canvas: el.querySelector('.lens') }));
    const boxes = new Float32Array(8);
    const shows = new Float32Array(2);
    const measure = () => panes.forEach((pane, i) => {
      const r = pane.el.getBoundingClientRect();
      // A menu that lies over another box is drawn by the page instead (.over in site.css).
      let over = false;
      if (pane.el.id === 'panel') {
        over = panes.some((other) => {
          if (other === pane) return false;
          const o = other.el.getBoundingClientRect();
          return r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top;
        });
        pane.el.classList.toggle('over', over);
      }
      boxes.set([r.left, r.top, r.width, r.height], i * 4);
      // The main picture shows the glass as strongly as the box itself is showing.
      const parentShows = Number(getComputedStyle(pane.el).opacity);
      shows[i] = !over && r.width > 2 && r.height > 2 ? parentShows : 0;
    });
    const copy = () => panes.forEach((pane, i) => {
      const [x, y, w, h] = boxes.subarray(i * 4, i * 4 + 4);
      if (!shows[i]) return;
      const width = Math.round(w * scale), height = Math.round(h * scale);
      if (pane.canvas.width !== width || pane.canvas.height !== height) { pane.canvas.width = width; pane.canvas.height = height; }
      const ctx2 = pane.canvas.getContext('2d');
      ctx2.clearRect(0, 0, width, height);
      ctx2.drawImage(water, x * scale, y * scale, width, height, 0, 0, width, height);
    });

    // Each box shows its own copy of the glass, so take the glass off the picture behind: left
    // there it shows as a second outline whenever the box is moving.
    const unglass = () => {
      gl.uniform2f(u.shows, 0, 0);
      gl.enable(gl.SCISSOR_TEST);
      panes.forEach((pane, i) => {
        const [x, y, w, h] = boxes.subarray(i * 4, i * 4 + 4);
        if (!shows[i]) return;
        gl.scissor(Math.floor(x * scale), Math.floor(water.height - (y + h) * scale), Math.ceil(w * scale) + 1, Math.ceil(h * scale) + 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      gl.disable(gl.SCISSOR_TEST);
    };

    // Where the rivers are, and a small frosted copy of the picture for the glass, come ready made
    // (scripts/pictures.py). Nothing is read back out of a picture here: some browsers hand a page
    // blank pixels when it does that, which lost the glow and turned the glass black.
    const W = 384;
    const H = rivers.length / W;
    // Red is how much river is at each point; g, b and a are how far each pulse must travel.
    const map = new Uint8Array(W * H * 4).fill(255);
    for (let i = 0; i < W * H; i++) map[i * 4] = rivers[i];
    const upload = () => {
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, map);
    };
    upload();
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, photo);
    gl.uniform2f(u.image, photo.naturalWidth, photo.naturalHeight);
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, frost);

    // How far every point is from the start when travelling along the channels. Crossing land
    // costs far more than following water, so a pulse goes round by the branches.
    const distances = (start) => {
      const best = new Float32Array(W * H).fill(Infinity);
      // Distances stay under 510, so a list per whole step is enough of a queue.
      const queue = Array.from({ length: 512 }, () => []);
      best[start] = 0;
      queue[0].push(start);
      for (let step = 0; step < 510; step++) {
        for (let n = 0; n < queue[step].length; n++) {
          const i = queue[step][n];
          if (Math.floor(best[i]) !== step) continue;
          const x = i % W, y = (i / W) | 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if ((!dx && !dy) || x + dx < 0 || x + dx >= W || y + dy < 0 || y + dy >= H) continue;
            const j = i + dy * W + dx;
            const dry = 1 - map[j * 4] / 255;
            const d = best[i] + (dx && dy ? 1.414 : 1) * (1 + dry * dry * 14);
            if (d < best[j] && d < 510) { best[j] = d; queue[Math.floor(d)].push(j); }
          }
        }
      }
      return best;
    };
    // Where a point of the screen falls on the river map.
    const onMap = (x, y) => {
      const cover = Math.max(width / photo.naturalWidth, height / photo.naturalHeight) * 1.04;
      return [
        ((x - width / 2) / (photo.naturalWidth * cover) + 0.5) * W,
        ((y - height / 2) / (photo.naturalHeight * cover) + 0.5) * H,
      ];
    };
    // Is the pointer on a river, with a few pixels of grace at its banks?
    const onRiver = (x, y) => {
      const [px, py] = onMap(x, y).map(Math.round);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const i = (py + dy) * W + px + dx;
        if (px + dx >= 0 && px + dx < W && py + dy >= 0 && py + dy < H && map[i * 4] > 110) return true;
      }
      return false;
    };
    const nearestRiver = (x, y) => {
      const [px, py] = onMap(x, y);
      let found = -1, short = Infinity;
      for (let i = 0; i < W * H; i++) {
        if (map[i * 4] < 150) continue;
        const d = (i % W - px) ** 2 + (((i / W) | 0) - py) ** 2;
        if (d < short) { short = d; found = i; }
      }
      return found;
    };

    const began = performance.now();
    const now = () => (performance.now() - began) / 1000;
    const pulses = new Float32Array([-100, -100, -100]);
    let next = 0;
    pulseFrom = (x, y) => {
      if (still.matches) return;
      const from = nearestRiver(x, y);
      if (from < 0) return;
      const d = distances(from);
      for (let i = 0; i < W * H; i++) map[i * 4 + 1 + next] = Math.min(255, d[i] / 2);
      upload();
      pulses[next] = now();
      next = (next + 1) % 3;
    };

    // Where the pointer has just been, each place fading after it leaves.
    let points = [];
    let pointer = null;
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer = { x: e.clientX, y: e.clientY, on: onRiver(e.clientX, e.clientY) };
      // Off the rivers nothing new is lit, and what was lit fades away behind.
      if (!pointer.on) return;
      const last = points.at(-1);
      if (!last || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 22) points = [...points.slice(1 - TRAIL), { x: pointer.x, y: pointer.y, t: now() }];
      else last.t = now();
    });
    document.documentElement.addEventListener('pointerleave', () => { pointer = null; });
    // A click or a tap on the picture, not on anything that does something else.
    addEventListener('click', (e) => {
      if (e.detail && !e.target.closest('a,button,input,textarea,label,form,.lensed,#pick')) pulseFrom(e.clientX, e.clientY);
    });

    let scale = 1;
    let width = 0, height = 0;
    const resize = () => {
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      if (stage.clientWidth === width && stage.clientHeight === height && ratio === scale) return;
      width = stage.clientWidth;
      height = stage.clientHeight;
      scale = ratio;
      water.width = Math.round(width * scale);
      water.height = Math.round(height * scale);
      gl.viewport(0, 0, water.width, water.height);
      gl.uniform2f(u.size, width, height);
      gl.uniform1f(u.scale, scale);
    };

    const trail = new Float32Array(TRAIL * 3);
    const frame = () => {
      // With motion turned off the water holds still; only the glass follows the boxes.
      const t = still.matches ? 0 : now();
      gl.uniform1f(u.time, t);
      trail.fill(0);
      if (!still.matches) {
        if (pointer?.on && points.length) points.at(-1).t = t;
        points.forEach((point, i) => trail.set([point.x, point.y, Math.exp(-(t - point.t) * 2.2)], i * 3));
      }
      gl.uniform3fv(u.trail, trail);
      gl.uniform3fv(u.pulses, pulses);
      // A scroll bar can come or go without the window changing size, so look every frame.
      resize();
      measure();
      gl.uniform4fv(u.boxes, boxes);
      gl.uniform2fv(u.shows, shows);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      copy();
      unglass();
      requestAnimationFrame(frame);
    };
    frame();
    photo.style.visibility = 'hidden';
    for (const pane of panes) pane.el.classList.add('live');
  }
  // The background starts once the picture and its two companions are all here. If one does not
  // arrive, the page keeps the still picture and the boxes keep their see-through CSS glass.
  const loaded = (img) => (img.complete && img.naturalWidth
    ? Promise.resolve(img)
    : new Promise((resolve, reject) => {
        img.addEventListener('load', () => resolve(img), { once: true });
        img.addEventListener('error', reject, { once: true });
      }));
  const base = photo.getAttribute('src').replace(/\.webp$/, '');
  const frost = new Image();
  frost.src = `${base}-mist.webp`;
  Promise.all([
    loaded(photo),
    loaded(frost),
    fetch(`${base}.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('no river map')))),
  ]).then(([, small, rivers]) => start(small, new Uint8Array(rivers)), () => {});
})();
