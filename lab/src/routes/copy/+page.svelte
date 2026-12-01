<script lang="ts">
  // A landing page with wordy, over-explained copy: the target of the Edit text tool (D-215).
  const features = [
    { title: 'Effortless scheduling', body: "Don't worry if you've never scheduled a shift before! Our intuitive, user-friendly scheduler is designed to guide you through every single step of the process, so you can feel confident and empowered as you build your team's week." },
    { title: 'Seamless payroll', body: 'Payroll can feel overwhelming, and that is completely okay. That is exactly why we built a powerful, cutting-edge payroll engine that takes care of everything for you, so you can focus on what truly matters most: your people.' },
    { title: 'Real-time insights', body: "It's important to note that data is only useful when you understand it. With our comprehensive, real-time dashboards, you'll gain actionable insights at a glance, helping you make smarter, data-driven decisions every single day." },
  ];
</script>

<svelte:head><title>Shiftly: scheduling for small teams</title></svelte:head>

<main class="copy">
  <section class="hero">
    <p class="eyebrow">Welcome to the future of work</p>
    <h1>Unlock the full potential of your team with Shiftly's powerful, all-in-one scheduling platform</h1>
    <p class="lede">
      Whether you're a small business owner just starting out or a seasoned manager with years of experience, Shiftly is here to help you every step of the way. Simply sign up, add your team, and let our innovative platform do the heavy lifting for you. It's really that easy!
    </p>
    <a class="cta" href="/copy#signup">Get started today for free, no credit card required!</a>
  </section>

  <section class="features">
    <h2>Why teams of all sizes love Shiftly</h2>
    {#each features as f (f.title)}
      <article>
        <h3>{f.title}</h3>
        <p>{f.body}</p>
      </article>
    {/each}
  </section>

  <section class="faq">
    <h2>Frequently asked questions</h2>
    <h3>Is Shiftly hard to learn?</h3>
    <p>Not at all! We understand that learning new software can be intimidating, so we've made sure that Shiftly is as simple and straightforward as possible. In fact, most of our customers are up and running in just a few minutes. And if you ever get stuck, our friendly support team is always just a click away, ready and eager to help you with any questions you might have.</p>
    <h3>Can I cancel anytime?</h3>
    <p>Absolutely. We believe in earning your trust, which is why you can cancel your subscription at any time, for any reason, with no hidden fees or complicated processes. We'll be sad to see you go, but we completely understand.</p>
  </section>
</main>

<style>
  .copy { max-width: 760px; margin: 0 auto; padding: 48px 24px; font: 16px/1.6 system-ui, sans-serif; color: #1f2937; }
  .eyebrow { text-transform: uppercase; letter-spacing: 0.08em; font-size: 12px; color: #6b7280; margin: 0 0 8px; }
  h1 { font-size: 36px; line-height: 1.15; margin: 0 0 16px; }
  .lede { font-size: 18px; color: #374151; }
  .cta { display: inline-block; margin-top: 8px; padding: 10px 16px; border-radius: 8px; background: #111827; color: #fff; text-decoration: none; }
  .features { margin-top: 48px; display: grid; gap: 16px; }
  article { padding: 16px; border: 1px solid #e5e7eb; border-radius: 10px; }
  h3 { margin: 0 0 6px; }
  .faq { margin-top: 48px; }
</style>
