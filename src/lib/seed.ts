import { addCandidates } from "./repo";
import type { Candidate } from "./types";

type RawCandidate = Omit<Candidate, "id" | "importedAt" | "consumed">;

// A realistic demo dataset so the app is usable immediately. These are
// illustrative sample profiles/posts — not scraped from LinkedIn. Replace them
// by importing your own candidates (e.g. a Sales Navigator export) on the
// Import page.
const DEMO: RawCandidate[] = [
  {
    kind: "person",
    name: "Marie Dubois",
    headline: "Network Architect at Cisco",
    company: "Cisco",
    location: "Brussels, Belgium",
    url: "https://www.linkedin.com/in/demo-marie-dubois",
    text: "Passionate about SASE, zero-trust networking and helping Belgian enterprises modernise their WAN.",
    source: "demo",
  },
  {
    kind: "person",
    name: "Tom Peeters",
    headline: "Observability Lead at Splunk",
    company: "Splunk",
    location: "Antwerp, Belgium",
    url: "https://www.linkedin.com/in/demo-tom-peeters",
    text: "Helping teams turn machine data into decisions. SIEM, SOAR and observability across the Benelux.",
    source: "demo",
  },
  {
    kind: "person",
    name: "Sophie Muller",
    headline: "Cybersecurity Consultant",
    company: "Post Luxembourg",
    location: "Luxembourg City, Luxembourg",
    url: "https://www.linkedin.com/in/demo-sophie-muller",
    text: "Focused on SOC modernisation and cloud security for regulated industries in Luxembourg.",
    source: "demo",
  },
  {
    kind: "person",
    name: "Nikolas Weber",
    headline: "Sales Engineer at Cisco",
    company: "Cisco",
    location: "Luxembourg",
    url: "https://www.linkedin.com/in/demo-nikolas-weber",
    text: "Full-stack observability and networking. Always happy to talk automation and SASE.",
    source: "demo",
  },
  {
    kind: "person",
    name: "Elena Rossi",
    headline: "Product Manager",
    company: "A local fintech",
    location: "Ghent, Belgium",
    url: "https://www.linkedin.com/in/demo-elena-rossi",
    text: "Building payment products. Interested in cloud and automation but new to observability.",
    source: "demo",
  },
  {
    kind: "post",
    name: "Marie Dubois",
    headline: "Network Architect at Cisco",
    company: "Cisco",
    location: "Brussels, Belgium",
    url: "https://www.linkedin.com/feed/update/demo-post-sase",
    text: "After six months of rollout, our SASE migration finally clicked. The biggest lesson: don't treat networking and security as separate programs. When we merged the teams and unified policy, mean-time-to-resolution for incidents dropped by 40%. Curious how other Belgian enterprises are structuring their teams around zero-trust.",
    source: "demo",
  },
  {
    kind: "post",
    name: "Tom Peeters",
    headline: "Observability Lead at Splunk",
    company: "Splunk",
    location: "Antwerp, Belgium",
    url: "https://www.linkedin.com/feed/update/demo-post-observability",
    text: "Hot take: most 'observability' initiatives are really just expensive logging. Real observability means you can ask new questions of your system without shipping new code. We rebuilt our SOC dashboards around that principle and cut alert fatigue dramatically. Happy to share the playbook.",
    source: "demo",
  },
  {
    kind: "post",
    name: "Sophie Muller",
    headline: "Cybersecurity Consultant",
    company: "Post Luxembourg",
    location: "Luxembourg City, Luxembourg",
    url: "https://www.linkedin.com/feed/update/demo-post-soc",
    text: "Regulated industries in Luxembourg are finally moving SOC operations to the cloud. The compliance conversation is hard, but the automation gains for SIEM triage are undeniable. If you're navigating this, the key is documenting your data residency story early.",
    source: "demo",
  },
  {
    kind: "post",
    name: "James Whitfield",
    headline: "Startup Founder",
    company: "Unrelated startup",
    location: "Berlin, Germany",
    url: "https://www.linkedin.com/feed/update/demo-post-offtopic",
    text: "We just closed our seed round for a consumer food delivery app. Grateful for the team and excited for what's next!",
    source: "demo",
  },
];

export function seedDemoCandidates(): number {
  return addCandidates(DEMO);
}
