import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUpRight, Check, CircleHelp, Cloud, Download, ExternalLink, Gamepad2, Globe2, LockKeyhole, Monitor, Smartphone, Sparkles, Wifi } from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import packageMetadata from '../package.json';
import './landing.css';

const ROUTES = { '/': 'home', '/setup': 'setup', '/consoles': 'consoles', '/releases': 'releases' };
const inApp = (path) => path === '/app' || path.startsWith('/app/');

export default function Landing() {
  const [route, setRoute] = useState(() => ROUTES[location.pathname] || 'home');
  const [release, setRelease] = useState({ loading: false, checked: false, published: false, version: '', assets: [] });

  useEffect(() => {
    const onPop = () => setRoute(ROUTES[location.pathname] || 'home');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (route !== 'releases' || release.loading || release.checked) return;
    setRelease((value) => ({ ...value, loading: true }));
    fetch(`/api/releases?clientVersion=${encodeURIComponent(packageMetadata.version)}`, { headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Release list unavailable')))
      .then((value) => setRelease({ loading: false, checked: true, published: Boolean(value.published), version: value.version || '', assets: value.assets || [], url: value.url || '' }))
      .catch(() => setRelease({ loading: false, checked: true, published: false, version: '', assets: [], url: '' }));
  }, [route, release.loading, release.published]);

  const go = (path) => {
    if (inApp(path)) { location.href = path; return; }
    history.pushState({}, '', path);
    setRoute(ROUTES[path] || 'home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const link = (path, children, className = '') => <a className={className} href={path} onClick={(event) => { if (!event.metaKey && !event.ctrlKey && event.button === 0) { event.preventDefault(); go(path); } }}>{children}</a>;
  const releaseAssets = release.assets.filter((asset) => /(?:\.(exe|dmg|deb|zip)|^SHA256SUMS\.txt)$/i.test(asset.name)).sort((a, b) => {
    const rank = (name) => /PC-ANYWHERE-SETUP\.exe$/i.test(name) ? 0 : /\.dmg$/i.test(name) ? 1 : /\.deb$/i.test(name) ? 2 : /PC-ANYWHERE-RELEASE\.zip$/i.test(name) ? 3 : /\.exe$/i.test(name) ? 4 : /\.zip$/i.test(name) ? 5 : 6;
    return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name);
  });
  const assetDescription = (asset) => /SHA256SUMS\.txt$/i.test(asset.name) ? 'SHA-256 checksums' : !asset.size ? 'Download' : asset.size < 1024 * 1024 ? `${Math.max(1, Math.round(asset.size / 1024))} KB` : `${Math.round(asset.size / 1024 / 1024)} MB`;

  return <div className="site-shell">
    <header className="site-header">
      {link('/', <><BrandMark /><span>PC <b>ANYWHERE</b></span></>, 'site-brand')}
      <nav className="site-nav" aria-label="Main navigation">
        {link('/setup', 'How it works')}{link('/consoles', 'Consoles')}{link('/releases', 'Downloads')}
      </nav>
      {link('/app/?connect=1', <>Open app <ArrowUpRight size={15} /></>, 'site-header-cta')}
    </header>

    {route === 'home' && <main>
      <section className="site-hero">
        <div className="hero-grain" />
        <div className="hero-copy">
          <div className="site-eyebrow"><span /> PRIVATE REMOTE ACCESS, MADE SIMPLE</div>
          <h1>Your PC.<br /><span>Wherever you are.</span></h1>
          <p>Use your Windows desktop and games from your phone, tablet, or laptop. Set up private access once; after that, connect with one tap.</p>
          <div className="hero-buttons">{link('/setup', <>Set up PC Anywhere <ArrowRight size={16} /></>, 'site-primary')}{link('/app/?connect=1', 'Open your app', 'site-secondary')}</div>
          <div className="hero-reassurance"><LockKeyhole size={14} /><span>Your devices connect over your private network.</span></div>
        </div>
        <div className="hero-visual" aria-label="PC Anywhere remote desktop preview">
          <div className="device-glow" />
          <div className="preview-window">
            <div className="preview-top"><span className="preview-lights"><i /><i /><i /></span><span>PC ANYWHERE <b>·</b> APP PREVIEW</span><span className="preview-secure"><LockKeyhole size={11} /> PRIVATE</span></div>
            <div className="preview-desktop"><div className="desktop-orbit orbit-a" /><div className="desktop-orbit orbit-b" /><div className="desktop-center"><BrandMark /><b>PC Anywhere</b><span>YOUR PC, WHEREVER YOU ARE</span></div><div className="desktop-dock"><span /><span /><span /><span /><span /></div></div>
            <div className="preview-bottom"><span><i /> One tap after setup</span><span>WebRTC <b>·</b> encrypted</span></div>
          </div>
          <div className="floating-device"><div className="phone-speaker" /><div className="phone-card"><Smartphone size={19} /><b>iPhone</b><span>Touch controls in Gaming</span><div className="phone-status"><i /> Ready to connect</div></div><div className="phone-home" /></div>
          <div className="float-label"><Wifi size={14} /><span>Private link</span><b>online</b></div>
        </div>
        <div className="hero-scroll"><span>BUILT FOR YOUR DEVICES</span><ArrowDown size={14} /></div>
      </section>

      <section className="site-proof">
        <div><span className="proof-icon"><Monitor size={17} /></span><span><b>Your Windows PC</b><small>Desktop, apps, games, and files</small></span></div>
        <div><span className="proof-icon"><Smartphone size={17} /></span><span><b>Phone, tablet, or laptop</b><small>Use Safari or another modern browser</small></span></div>
        <div><span className="proof-icon"><Globe2 size={17} /></span><span><b>At home or away</b><small>Works over your private network</small></span></div>
      </section>

      <section className="site-section setup-preview">
        <div className="section-intro"><div className="site-eyebrow">A SIMPLE FIRST SETUP</div><h2>One setup.<br />One tap after that.</h2><p>Remote access needs one-time pairing and a secure network setup. PC Anywhere remembers your authorised device so you can get straight back to your PC next time.</p>{link('/setup', <>See the setup steps <ArrowRight size={15} /></>, 'text-link')}</div>
        <div className="setup-steps-card"><div className="setup-step"><span>01</span><div><b>Install on your PC</b><small>Run the Windows setup once. It keeps your existing Sunshine installation separate.</small></div><Check size={17} /></div><div className="setup-step"><span>02</span><div><b>Pair your device</b><small>Join the same private Tailscale network and approve the pairing on your PC.</small></div><Check size={17} /></div><div className="setup-step"><span>03</span><div><b>Tap Connect</b><small>Launch the desktop or gaming stream from your saved device.</small></div><ArrowRight size={17} /></div><div className="setup-card-foot"><LockKeyhole size={14} /> No public inbound ports or paid gaming relay required.</div></div>
      </section>

      <section className="site-section capabilities-section"><div className="section-heading-site"><div><div className="site-eyebrow">ONE PLACE, CLEAR OPTIONS</div><h2>PC control and console play.</h2></div><span>Browser access where supported.<br />Official apps where required.</span></div><div className="capability-grid">
        <Capability icon={Monitor} label="PC ANYWHERE" title="Your Windows PC" body="Stream the desktop, launch apps, manage files, and use touch controls in Gaming mode." badge="Built in" />
        <Capability icon={Gamepad2} label="XBOX" title="Play in your browser" body="Open Microsoft's official remote-play site in a supported browser. The console and account need one-time setup." badge="Official browser play" />
        <Capability icon={Smartphone} label="PLAYSTATION" title="PS5 Remote Play" body="Continue in Sony's official Remote Play app. Turn on the console from Rest Mode when its network wake settings are enabled." badge="Official app handoff" />
      </div><div className="site-callout"><CircleHelp size={16} /><span>Switch video can be streamed through a PC capture card; use a controller paired with the console.</span>{link('/consoles', 'See device guide', 'callout-link')}</div></section>

      <section className="site-end-cta"><div className="end-cta-orb" /><div><div className="site-eyebrow">READY WHEN YOU ARE</div><h2>Start with your PC.</h2><p>Install the host, pair your phone, and connect from wherever you have internet.</p></div>{link('/setup', <>Get started <ArrowRight size={16} /></>, 'site-primary')}</section>
    </main>}

    {route === 'setup' && <SitePage title="Set up once. Connect in a tap." kicker="GETTING STARTED" lead="Install the host, sign in to your private network on each device, and approve the initial connection. PC Anywhere finishes the network setup and pairs your phone automatically." >
      <div className="guide-timeline">
        <GuideStep number="01" title="Install the Windows host">Run <b>PC-ANYWHERE-SETUP.exe</b>. It installs the streaming host, file and app controls, gamepad support, and Tailscale when needed. Your existing Sunshine installation stays separate.</GuideStep>
        <GuideStep number="02" title="Sign in on both devices">Sign in to Tailscale on the PC and phone with the same account. On iPhone, install Tailscale from the App Store and approve its VPN prompt. A cable is not needed.</GuideStep>
        <GuideStep number="03" title="Approve the private connection">After Tailscale signs in, PC Anywhere requests Windows network approval and opens the pairing page automatically. Scan the pairing QR with your phone and approve that phone on the PC.</GuideStep>
        <GuideStep number="04" title="Approve streaming once">Create a Sunshine username and password on the PC, then enter the one-time PIN shown in the phone app on Sunshine’s local page.</GuideStep>
        <GuideStep number="05" title="Connect in a tap">Add PC Anywhere to your iPhone Home Screen. After pairing, tap <b>Connect</b> to open the desktop or Gaming mode. The touch controller appears with Gaming streams, including games launched from Apps.</GuideStep>
      </div>
      <div className="guide-note"><LockKeyhole size={17} /><span><b>Automatic after the first connection</b><small>PC Anywhere remembers your approved phone, configures its private network routes after Tailscale sign-in, and keeps the PC awake while it is plugged in. Windows and iPhone show their standard approval prompts once.</small></span></div>
      <div className="guide-actions">{link('/releases', <>Get the release <Download size={15} /></>, 'site-primary')}{link('/app/?connect=1', 'Open PC Anywhere', 'site-secondary')}</div>
    </SitePage>}

    {route === 'consoles' && <SitePage title="Connect the way each console allows." kicker="DEVICE GUIDE" lead="PC Anywhere gives you one clear starting point. Console streaming still uses each console maker's supported service and setup." >
      <div className="console-guide-grid">
        <article className="console-guide featured"><div className="console-logo ps-logo">PS</div><div className="site-eyebrow">PLAYSTATION 5</div><h2>Open PS Remote Play</h2><p>Use Sony’s official app to stream your PS5 to a phone or computer. Set up Remote Play once and leave the console in Rest Mode for network wake.</p><ol><li>Enable Remote Play on the PS5.</li><li>In Rest Mode settings, turn on “Stay Connected to the Internet” and “Enable Turning on PS5 from Network.”</li><li>Sign in to the official app with your PlayStation account.</li></ol><div className="console-power-note">Sony cloud streaming can play selected games while the console is off using PlayStation Portal and Plus Premium in supported regions.</div><a className="site-primary" href="https://www.playstation.com/en-us/remote-play/" target="_blank" rel="noreferrer">Open PlayStation Remote Play <ExternalLink size={15} /></a></article>
        <article className="console-guide"><div className="console-logo xbox-logo">X</div><div className="site-eyebrow">XBOX ONE · SERIES X|S</div><h2>Play from a browser</h2><p>Xbox offers console Remote Play on supported phone and laptop browsers. Sign in with your Xbox account and enable remote features on the console first.</p><div className="console-spacer" /><a className="site-primary" href="https://www.xbox.com/remoteplay" target="_blank" rel="noreferrer">Open Xbox Remote Play <ExternalLink size={15} /></a></article>
        <article className="console-guide"><div className="console-logo switch-logo">N</div><div className="site-eyebrow">NINTENDO SWITCH</div><h2>Stream through your PC</h2><p>With a docked Switch and HDMI capture card, open the capture card in OBS on the PC. Connect to the PC desktop in PC Anywhere to view the capture; use a controller paired directly with the Switch to play.</p><ol><li>Connect the dock’s HDMI output to a capture card on the PC.</li><li>Open the capture source in OBS and enable its audio.</li><li>Start a PC Anywhere desktop stream and use your Switch controller.</li></ol><div className="console-spacer" /><span className="status-tag">Capture card required</span></article>
      </div>
    </SitePage>}

    {route === 'releases' && <SitePage title="Downloads, in one place." kicker="RELEASES" lead="Use PC Anywhere in your browser, or download a desktop package when one is published for your system." >
      {release.loading ? <div className="release-empty"><div className="release-spinner" /><b>Checking published releases…</b></div> : release.published ? <div className="release-panel"><div className="release-panel-head"><span><Sparkles size={17} /> LATEST RELEASE</span><b>{release.version}</b></div><div className="download-list">{releaseAssets.map((asset) => <a className="download-row" key={asset.name} href={asset.url}><span className="download-icon"><Download size={17} /></span><span><b>{asset.name}</b><small>{assetDescription(asset)}</small></span><ArrowUpRight size={17} /></a>)}</div><a className="release-all" href={release.url} target="_blank" rel="noreferrer">View release notes <ExternalLink size={14} /></a></div> : <div className="release-empty"><div className="release-empty-mark"><Download size={21} /></div><b>No public release is published yet.</b><p>The downloads page will list Windows, macOS, Linux, and SHA-256 checksum files after a GitHub release is published. You can still open the browser app now.</p>{link('/app/?connect=1', <>Open the browser app <ArrowRight size={15} /></>, 'site-primary')}</div>}
      <div className="release-platforms"><span><b>Browser PWA</b><small>iPhone, Android, laptops</small></span><span><b>Windows host</b><small>Remote PC agent + streaming</small></span><span><b>macOS / Linux</b><small>Desktop client builds from release CI</small></span></div>
    </SitePage>}

    <footer className="site-footer"><a className="site-brand" href="/" onClick={(event) => { event.preventDefault(); go('/'); }}><BrandMark /><span>PC <b>ANYWHERE</b></span></a><span>Private access for your own devices.</span><div>{link('/setup', 'Setup')}{link('/consoles', 'Device guide')}{link('/releases', 'Downloads')}</div></footer>
  </div>;
}

function Capability({ icon: Icon, label, title, body, badge }) { return <article className="capability-card"><div className="capability-icon"><Icon size={19} /></div><div className="site-eyebrow">{label}</div><h3>{title}</h3><p>{body}</p><span className="status-tag"><i />{badge}</span></article>; }
function SitePage({ title, kicker, lead, children }) { return <main className="site-page"><div className="site-page-top"><div className="site-eyebrow"><span />{kicker}</div><h1>{title}</h1><p>{lead}</p></div>{children}</main>; }
function GuideStep({ number, title, children }) { return <article className="guide-step"><span>{number}</span><div><h2>{title}</h2><p>{children}</p></div><Check size={18} /></article>; }
