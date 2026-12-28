/* =========================================================
   Parag Vadher Portfolio — Interactive Graphics & Telemetry
   ========================================================= */

(() => {
  'use strict';

  /* ---------- 1. Theme Persistence ---------- */
  const html = document.documentElement;
  const themeBtn = document.getElementById('themeToggle');
  const savedTheme = localStorage.getItem('pv-theme');
  if (savedTheme === 'light' || savedTheme === 'dark') {
    html.setAttribute('data-theme', savedTheme);
  }

  themeBtn?.addEventListener('click', () => {
    const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', next);
    localStorage.setItem('pv-theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#060a12' : '#f5f8fc');
  });

  /* ---------- 2. Mobile Nav & Scroll Progress ---------- */
  const mobileBtn = document.getElementById('mobileMenuBtn');
  const navLinks = document.getElementById('navLinks');
  mobileBtn?.addEventListener('click', () => {
    const open = navLinks.classList.toggle('open');
    mobileBtn.setAttribute('aria-expanded', String(open));
  });
  navLinks?.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => {
      navLinks.classList.remove('open');
      mobileBtn?.setAttribute('aria-expanded', 'false');
    });
  });

  const scrollProgress = document.getElementById('scrollProgress');
  const updateProgress = () => {
    const h = document.documentElement.scrollHeight - window.innerHeight;
    const pct = h > 0 ? Math.min(100, (window.scrollY / h) * 100) : 0;
    if (scrollProgress) scrollProgress.style.width = `${pct}%`;
  };
  window.addEventListener('scroll', updateProgress, { passive: true });
  updateProgress();

  // Active nav highlight
  const sections = [...document.querySelectorAll('section[id]')];
  const navAnchors = [...document.querySelectorAll('.nav-links a')];
  const sectionObs = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const id = entry.target.id;
        navAnchors.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${id}`));
      });
    },
    { rootMargin: '-40% 0px -50% 0px' }
  );
  sections.forEach((s) => sectionObs.observe(s));

  /* ---------- 3. Role Cycling Text ---------- */
  const roles = [
    'Cloud Engineer',
    'Site Reliability Engineer (SRE)',
    'DevOps & IaC Specialist',
    'Cloud Security & IAM Engineer',
    'ZK-Proof Researcher',
  ];
  const roleEl = document.getElementById('roleCycle');
  let roleIdx = 0;
  let charIdx = roles[0].length;
  let deleting = false;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (roleEl && !prefersReduced) {
    const tick = () => {
      const target = roles[roleIdx];
      if (!deleting) {
        charIdx++;
        roleEl.textContent = target.slice(0, charIdx);
        if (charIdx >= target.length) {
          deleting = true;
          setTimeout(tick, 1850);
          return;
        }
        setTimeout(tick, 52);
      } else {
        charIdx--;
        roleEl.textContent = target.slice(0, charIdx);
        if (charIdx <= 0) {
          deleting = false;
          roleIdx = (roleIdx + 1) % roles.length;
          setTimeout(tick, 280);
          return;
        }
        setTimeout(tick, 28);
      }
    };
    setTimeout(() => {
      deleting = true;
      tick();
    }, 2000);
  }

  /* ---------- 4. Interactive Hero Topology Canvas ---------- */
  const canvas = document.getElementById('topologyCanvas');
  if (canvas && !prefersReduced) {
    const ctx = canvas.getContext('2d');
    const nodes = [];
    const NODE_COUNT = 34;
    const pointer = { x: -999, y: -999 };
    let w = 0;
    let h = 0;

    const resize = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const seed = () => {
      nodes.length = 0;
      const palette = ['#22d3ee', '#10b981', '#818cf8'];
      for (let i = 0; i < NODE_COUNT; i++) {
        nodes.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.34,
          vy: (Math.random() - 0.5) * 0.34,
          r: Math.random() * 2 + 1.4,
          color: palette[i % palette.length],
        });
      }
    };

    canvas.parentElement.addEventListener('pointermove', (e) => {
      const rect = canvas.parentElement.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
    });
    canvas.parentElement.addEventListener('pointerleave', () => {
      pointer.x = -999;
      pointer.y = -999;
    });

    resize();
    seed();
    window.addEventListener('resize', () => {
      resize();
      seed();
    });

    const render = () => {
      ctx.clearRect(0, 0, w, h);
      const isLight = html.getAttribute('data-theme') === 'light';
      const maxDist = 148;

      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        a.x += a.vx;
        a.y += a.vy;
        if (a.x < 0 || a.x > w) a.vx *= -1;
        if (a.y < 0 || a.y > h) a.vy *= -1;

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d = Math.hypot(dx, dy);
          if (d < maxDist) {
            const alpha = (1 - d / maxDist) * (isLight ? 0.16 : 0.2);
            ctx.strokeStyle = `rgba(34, 211, 238, ${alpha})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }

        const pd = Math.hypot(a.x - pointer.x, a.y - pointer.y);
        if (pd < 180) {
          ctx.strokeStyle = `rgba(16, 185, 129, ${(1 - pd / 180) * 0.42})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(pointer.x, pointer.y);
          ctx.stroke();
        }

        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(render);
    };
    requestAnimationFrame(render);
  }

  /* ---------- 5. Reveal Animations + KPI Counters & Rings ---------- */
  const animateCounter = (el) => {
    const target = parseFloat(el.dataset.target || '0');
    const suffix = el.dataset.suffix || '';
    const decimals = parseInt(el.dataset.decimals || '0', 10);
    const useComma = el.dataset.format === 'comma';
    const duration = 1200;
    const start = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = target * eased;
      let str = decimals > 0 ? val.toFixed(decimals) : Math.round(val).toString();
      if (useComma) str = Math.round(val).toLocaleString('en-US');
      el.textContent = str + suffix;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  const revealObs = new IntersectionObserver(
    (entries, obs) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('visible');

        // Animate rings & counters once inside metrics strip
        entry.target.querySelectorAll('.metric-ring').forEach((ring) => {
          const pct = parseFloat(ring.dataset.progress || '100');
          const circle = ring.querySelector('.ring-fill');
          if (circle) {
            const circ = 119.38;
            circle.style.strokeDashoffset = String(circ * (1 - pct / 100));
          }
        });
        entry.target.querySelectorAll('.counter').forEach((c) => {
          if (!c.dataset.animated) {
            c.dataset.animated = '1';
            if (!prefersReduced) animateCounter(c);
          }
        });
        obs.unobserve(entry.target);
      });
    },
    { threshold: 0.14 }
  );

  document.querySelectorAll('.reveal').forEach((el) => revealObs.observe(el));

  /* ---------- 6. PrivateStamping Interactive Pipeline ---------- */
  const stageData = {
    ingest: {
      title: 'Multi-Cloud Audit Log Ingestion',
      body: 'Captures raw infrastructure audit events from AWS CloudTrail (~7 min E2E immutability SLA) and Azure Event Hubs (~18 min E2E immutability SLA) with full tamper-evidence scope.',
      badge: 'SLA: ~7m AWS / ~18m Azure',
    },
    normalize: {
      title: 'EventBridge & Lambda Schema Normalization + DLQ',
      body: 'Serverless Python/JavaScript Lambdas normalize heterogeneous logs into a canonical 6-field schema (Time, Actor, Action, IP, Status, Cloud ID) and serialize fixed-size witness batches. Malformed "poison pill" payloads are isolated to a Dead-Letter Queue while 1,125 valid logs process uninterrupted.',
      badge: '6-Field Schema · DLQ Safe',
    },
    merkle: {
      title: 'Poseidon-Hashed Merkle Accumulator (Depth-11)',
      body: 'Aggregates normalized event batches into a Depth-11 Merkle tree in 220 ms off-chain using ZK-friendly Poseidon hashing, and links consecutive batches via cryptographic root chaining: newRoot = Poseidon(prevRoot, batchRoot) to detect omitted or reordered batches.',
      badge: '220 ms Off-Chain Build',
    },
    zk: {
      title: 'Expanded Circom / Groth16 Circuit & Ephemeral P2P Relay',
      body: 'Expanded the Circom/Groth16 circuit from 3 to 6 input fields to enforce schema validity and chronological ordering inside the proof. An ephemeral P2P relay moves witness/proof artifacts off-chain to minimize gas and state bloat.',
      badge: 'Groth16 · 3 → 6 Inputs',
    },
    chain: {
      title: 'On-Chain Verification on Ethereum Sepolia',
      body: 'Deployed Solidity verifier and registry contracts on Ethereum Sepolia. Debugged and resolved a decimal-versus-hexadecimal formatting mismatch between snarkjs outputs and the Solidity verifier, achieving deterministic O(1) cost of 49,893 gas across 76.0 KB – 195.9 KB payloads.',
      badge: '49,893 Gas · O(1) Constant',
    },
  };

  const stageBtns = [...document.querySelectorAll('.stage-btn')];
  const stageDetail = document.getElementById('stageDetail');

  const renderStage = (key) => {
    const d = stageData[key];
    if (!d || !stageDetail) return;
    stageDetail.innerHTML = `
      <div>
        <h4>${d.title}</h4>
        <p>${d.body}</p>
      </div>
      <span class="stage-meta-badge">${d.badge}</span>
    `;
  };

  stageBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      stageBtns.forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      renderStage(btn.dataset.stage);
    });
  });
  renderStage('ingest');

  /* ---------- 7. Constant Gas O(1) Interactive Simulator ---------- */
  const slider = document.getElementById('payloadSlider');
  const payloadVal = document.getElementById('payloadVal');
  const naiveGasVal = document.getElementById('naiveGasVal');
  const savingsPct = document.getElementById('savingsPct');
  const gasMarkerLine = document.getElementById('gasMarkerLine');
  const gasDotNaive = document.getElementById('gasDotNaive');
  const gasDotZK = document.getElementById('gasDotZK');

  const ZK_GAS = 49893;
  const updateGasSim = () => {
    if (!slider) return;
    const kb = parseFloat(slider.value);
    const minKb = 76.0;
    const maxKb = 195.9;
    const t = Math.max(0, Math.min(1, (kb - minKb) / (maxKb - minKb)));

    // Map t onto SVG coordinates x: [56, 438], naive line y: [120, 30]
    const x = 56 + t * (438 - 56);
    const yNaive = 120 - t * (120 - 30);

    // Illustrative proportional gas value matching the plotted line (y=176 is 0, y=24 is 400k)
    const naiveGas = Math.round(((176 - yNaive) / (176 - 24)) * 400000);
    const adv = Math.round(((naiveGas - ZK_GAS) / naiveGas) * 100);

    if (payloadVal) payloadVal.textContent = `${kb.toFixed(1)} KB`;
    if (naiveGasVal) naiveGasVal.textContent = `~${naiveGas.toLocaleString('en-US')} gas`;
    if (savingsPct) savingsPct.textContent = `~${adv}% lower`;
    if (gasMarkerLine) {
      gasMarkerLine.setAttribute('x1', x.toFixed(1));
      gasMarkerLine.setAttribute('x2', x.toFixed(1));
    }
    if (gasDotNaive) {
      gasDotNaive.setAttribute('cx', x.toFixed(1));
      gasDotNaive.setAttribute('cy', yNaive.toFixed(1));
    }
    if (gasDotZK) {
      gasDotZK.setAttribute('cx', x.toFixed(1));
    }
  };
  slider?.addEventListener('input', updateGasSim);
  updateGasSim();

  /* ---------- 8. Interactive 7-Axis Skills Radar & Browser ---------- */
  const skillDomains = [
    {
      id: 'aws',
      short: 'AWS & Cloud',
      title: 'Amazon Web Services & Cloud',
      score: 0.94,
      tag: 'Primary Core',
      desc: 'Multi-region, multi-AZ production cloud architecture, IAM governance, serverless log ingestion, and automated EC2 FinOps optimization.',
      items: ['EC2', 'S3', 'Lambda', 'IAM', 'IAM Identity Center (SSO)', 'VPC', 'DynamoDB', 'Kinesis Data Streams', 'CloudTrail', 'EventBridge', 'Fargate', 'SageMaker', 'CloudWatch', 'Microsoft Azure', 'Cloud Architecture', 'FinOps'],
    },
    {
      id: 'sre',
      short: 'SRE & Ops',
      title: 'SRE, Monitoring & Support',
      score: 0.92,
      tag: '99.9% SLA',
      desc: 'High-availability production operations, priority SLA ownership, automated DR incremental backups, incident response, and root cause analysis.',
      items: ['High Availability (HA)', 'Fault Tolerance', 'Disaster Recovery (DR)', 'Automated Backups', 'Load Balancing', 'Capacity Planning', 'SLA Reporting', 'Priority SLAs', 'Incident Response', 'Root Cause Analysis (RCA)', 'CloudWatch', 'Datadog', 'New Relic', 'ServiceNow', 'JIRA'],
    },
    {
      id: 'security',
      short: 'Security',
      title: 'Security & Networking',
      score: 0.88,
      tag: 'Zero-Trust Focus',
      desc: 'Enterprise vulnerability assessments, threat mitigation, least-privilege RBAC/SSO, SSL/TLS lifecycle management, and end-to-end encryption.',
      items: ['Cloud Security', 'Vulnerability Assessments', 'Threat Mitigation', 'IAM Governance (Least-Privilege RBAC)', 'SSO', 'SSL/TLS Certificates', 'Server Hardening', 'Networking', 'End-to-End Encryption (E2EE)'],
    },
    {
      id: 'devops',
      short: 'DevOps',
      title: 'DevOps & Containers',
      score: 0.82,
      tag: 'IaC & CI/CD',
      desc: 'Infrastructure as Code with Terraform and Ansible, containerized workloads with Docker, and automated GitHub Actions pipelines.',
      items: ['Terraform', 'Ansible', 'Docker', 'Docker Containers', 'Kubernetes', 'GitHub Actions', 'Git'],
    },
    {
      id: 'systems',
      short: 'Systems',
      title: 'Systems & Servers',
      score: 0.91,
      tag: 'Linux & Windows',
      desc: 'Hardened enterprise RHEL 9, RHEL, and CentOS administration, Windows Server multi-region upgrades, Apache performance tuning, and provisioning.',
      items: ['Linux (RHEL 9, RHEL, CentOS)', 'Windows Server', 'Apache', 'Cloud/VPS/Dedicated Administration', 'System & Software Provisioning'],
    },
    {
      id: 'code',
      short: 'Code & Web',
      title: 'Programming & Web',
      score: 0.83,
      tag: 'Automation + Apps',
      desc: 'Cloud automation with Python (boto3) and Bash, real-time ASGI/WebSocket backends with Django Channels, plus Node.js, Solidity, and Circom.',
      items: ['Python (boto3)', 'Django', 'Django REST Framework', 'Django Channels', 'Daphne', 'WebSockets', 'Redis', 'SQLite', 'Bash Scripting', 'Node.js', 'Express', 'JavaScript', 'Solidity', 'Circom'],
    },
    {
      id: 'zk',
      short: 'ZK & Web3',
      title: 'Web3 & ZK Cryptography',
      score: 0.86,
      tag: 'MSc Research',
      desc: 'Zero-knowledge Merkle Accumulators, Groth16 circuits, Poseidon hashing, private ledgers, and gas-constant Ethereum Sepolia verification.',
      items: ['ZK Cryptography', 'ZK-Merkle Accumulators (Circom/snarkjs)', 'Groth16', 'Poseidon Hashing', 'Ethereum Sepolia', 'Private Ledger', 'Ephemeral P2P Relay'],
    },
  ];

  const radarSvg = document.getElementById('skillsRadar');
  const domainTabs = document.getElementById('domainTabs');
  const domainPanel = document.getElementById('domainPanel');
  let activeDomain = 'aws';

  const drawRadar = () => {
    if (!radarSvg) return;
    const cx = 230;
    const cy = 176;
    const maxR = 104;
    const n = skillDomains.length;
    const ns = 'http://www.w3.org/2000/svg';

    const el = (tag, attrs = {}) => {
      const node = document.createElementNS(ns, tag);
      Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
      return node;
    };

    radarSvg.innerHTML = '';

    // Defs gradient
    const defs = el('defs');
    const grad = el('linearGradient', { id: 'radarFill', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    grad.appendChild(el('stop', { offset: '0%', 'stop-color': '#22d3ee', 'stop-opacity': '0.32' }));
    grad.appendChild(el('stop', { offset: '100%', 'stop-color': '#10b981', 'stop-opacity': '0.28' }));
    defs.appendChild(grad);
    radarSvg.appendChild(defs);

    const pointAt = (i, radius) => {
      const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
      return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
    };

    // Concentric polygons
    [0.25, 0.5, 0.75, 1].forEach((lvl) => {
      const pts = skillDomains.map((_, i) => pointAt(i, maxR * lvl).join(',')).join(' ');
      radarSvg.appendChild(
        el('polygon', {
          points: pts,
          fill: 'none',
          stroke: 'rgba(148,163,184,0.18)',
          'stroke-width': lvl === 1 ? '1.2' : '0.8',
          'stroke-dasharray': lvl === 1 ? '' : '3 3',
        })
      );
    });

    // Axes
    skillDomains.forEach((_, i) => {
      const [x, y] = pointAt(i, maxR);
      radarSvg.appendChild(el('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: 'rgba(148,163,184,0.16)', 'stroke-width': '1' }));
    });

    // Data polygon
    const dataPts = skillDomains.map((d, i) => pointAt(i, maxR * d.score).join(',')).join(' ');
    radarSvg.appendChild(
      el('polygon', {
        points: dataPts,
        fill: 'url(#radarFill)',
        stroke: '#22d3ee',
        'stroke-width': '2',
      })
    );

    // Vertices & Labels
    skillDomains.forEach((d, i) => {
      const [vx, vy] = pointAt(i, maxR * d.score);
      const isAct = d.id === activeDomain;
      const dot = el('circle', {
        cx: vx,
        cy: vy,
        r: isAct ? '7' : '4.5',
        fill: isAct ? '#10b981' : '#22d3ee',
        stroke: '#060a12',
        'stroke-width': '2',
        class: 'radar-vertex',
      });
      dot.addEventListener('click', () => selectDomain(d.id));
      radarSvg.appendChild(dot);

      const [lx, ly] = pointAt(i, maxR + 24);
      const anchor = Math.abs(lx - cx) < 18 ? 'middle' : lx > cx ? 'start' : 'end';
      const label = el('text', {
        x: lx,
        y: ly + 4,
        'text-anchor': anchor,
        class: `radar-label${isAct ? ' active' : ''}`,
      });
      label.textContent = d.short;
      label.addEventListener('click', () => selectDomain(d.id));
      radarSvg.appendChild(label);
    });
  };

  const renderTabs = () => {
    if (!domainTabs) return;
    domainTabs.innerHTML = '';
    skillDomains.forEach((d) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `domain-tab${d.id === activeDomain ? ' active' : ''}`;
      btn.role = 'tab';
      btn.setAttribute('aria-selected', String(d.id === activeDomain));
      btn.textContent = d.short;
      btn.addEventListener('click', () => selectDomain(d.id));
      domainTabs.appendChild(btn);
    });
  };

  const renderPanel = () => {
    const d = skillDomains.find((x) => x.id === activeDomain);
    if (!d || !domainPanel) return;
    domainPanel.innerHTML = `
      <div class="domain-panel-head">
        <h3>${d.title}</h3>
        <span class="pill pill-cyan font-mono">${d.tag}</span>
      </div>
      <p class="domain-panel-desc">${d.desc}</p>
      <div class="skill-chip-grid">
        ${d.items.map((item) => `<span class="skill-chip">${item}</span>`).join('')}
      </div>
    `;
  };

  const selectDomain = (id) => {
    activeDomain = id;
    drawRadar();
    renderTabs();
    renderPanel();
  };

  selectDomain('aws');

  /* ---------- 9. Copy-to-Clipboard Toast ---------- */
  const toast = document.getElementById('toast');
  let toastTimer = null;
  const showToast = (msg) => {
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  };

  document.querySelectorAll('.copy-trigger').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const value = btn.dataset.copy;
      const label = btn.dataset.label || 'Copied!';
      try {
        await navigator.clipboard.writeText(value);
        showToast(`✓ ${label} (${value})`);
      } catch {
        showToast(value);
      }
    });
  });

  /* ---------- 10. Current Year ---------- */
  const yearEl = document.getElementById('yearNow');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
