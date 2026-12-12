// Profession categories: who Frontrow is for. Picking one tailors the Brand page's choices,
// the "fill with suggestions" starting point, and tells the AI what kind of professional you are.
// No commas inside items: comma-separated fields would read them back as two.

export interface Profession {
  id: string;
  label: string;
  /** One line for the picker. */
  blurb: string;
  pillars: string[];
  connections: string[];
  intents: string[];
  motivations: string[];
  thinking: string[];
  linkedinPersona: string;
  xPersona: string;
}

export const PROFESSIONS: Profession[] = [
  {
    id: 'developer', label: 'Developer', blurb: 'Software, web, mobile, devops',
    pillars: ['Lessons from building', 'Developer tools', 'Code quality', 'Career growth', 'Open source'],
    connections: ['Software engineer', 'Engineering manager', 'CTO', 'Developer advocate', 'Hiring manager', 'Founder'],
    intents: ['Peers to learn from', 'Job offers', 'Collaborators', 'Clients'],
    motivations: ['Get hired', 'Build authority in my niche', 'Learn in public', 'Get clients or freelance work'],
    thinking: ['Hands-on builder view', 'First principles', 'Practical how-to', 'Learns from failures'],
    linkedinPersona: 'Experienced practitioner', xPersona: 'Building in public',
  },
  {
    id: 'founder', label: 'Founder / CEO', blurb: 'Building and running a company',
    pillars: ['Building the company', 'Lessons from building', 'Leadership', 'Fundraising', 'Hiring'],
    connections: ['Founder', 'CEO', 'Investor', 'VC', 'Angel investor', 'Head of Product'],
    intents: ['Customers', 'Investors', 'Hiring talent', 'Partnerships'],
    motivations: ['Get clients or freelance work', 'Raise funding', 'Recruit for my team', 'Launch a product', 'Build authority in my niche'],
    thinking: ['Long-term view', 'Story first', 'Contrarian', 'Learns from failures'],
    linkedinPersona: 'Founder sharing the journey', xPersona: 'Building in public',
  },
  {
    id: 'eng-leader', label: 'Engineering leader', blurb: 'CTO, VP Eng, engineering manager',
    pillars: ['Engineering leadership', 'Team building', 'Architecture decisions', 'Hiring', 'Developer productivity'],
    connections: ['CTO', 'VP Engineering', 'Engineering manager', 'Founder', 'Software engineer'],
    intents: ['Peers to learn from', 'Hiring talent', 'Speaking invites', 'Job offers'],
    motivations: ['Build authority in my niche', 'Recruit for my team', 'Get speaking invites', 'Get hired'],
    thinking: ['Systems thinking', 'Data over opinions', 'Long-term view', 'Makes complex things simple'],
    linkedinPersona: 'Experienced practitioner', xPersona: 'Sharp and direct',
  },
  {
    id: 'product', label: 'Product manager', blurb: 'Product, strategy, discovery',
    pillars: ['Product strategy', 'User research', 'Shipping and prioritisation', 'Metrics', 'Career growth'],
    connections: ['Product manager', 'Head of Product', 'CPO', 'Designer', 'Founder', 'Engineering manager'],
    intents: ['Peers to learn from', 'Job offers', 'Collaborators', 'Mentors'],
    motivations: ['Get hired', 'Build authority in my niche', 'Learn in public', 'Grow my audience'],
    thinking: ['Data over opinions', 'Asks sharp questions', 'Story first', 'Makes complex things simple'],
    linkedinPersona: 'Friendly expert', xPersona: 'Hot takes',
  },
  {
    id: 'designer', label: 'Designer', blurb: 'Product, UX, brand design',
    pillars: ['Design process', 'UX details', 'Design systems', 'Portfolio work', 'Working with engineers'],
    connections: ['Designer', 'Head of Product', 'Founder', 'Product manager', 'Hiring manager'],
    intents: ['Clients', 'Job offers', 'Collaborators', 'Peers to learn from'],
    motivations: ['Get clients or freelance work', 'Get hired', 'Grow my audience', 'Build authority in my niche'],
    thinking: ['Story first', 'Makes complex things simple', 'Asks sharp questions', 'Practical how-to'],
    linkedinPersona: 'Storyteller', xPersona: 'Funny and witty',
  },
  {
    id: 'data-ai', label: 'Data / AI', blurb: 'Data science, ML, AI engineering',
    pillars: ['AI in production', 'Evals and reliability', 'Data quality', 'Research explained', 'Tools I use'],
    connections: ['AI engineer', 'Data scientist', 'Researcher', 'CTO', 'Founder'],
    intents: ['Peers to learn from', 'Collaborators', 'Clients', 'Job offers'],
    motivations: ['Build authority in my niche', 'Get clients or freelance work', 'Get hired', 'Learn in public'],
    thinking: ['Data over opinions', 'First principles', 'Makes complex things simple', 'Contrarian'],
    linkedinPersona: 'Helpful teacher', xPersona: 'Sharp and direct',
  },
  {
    id: 'marketing', label: 'Marketer', blurb: 'Growth, content, brand',
    pillars: ['Growth experiments', 'Content strategy', 'Positioning', 'Case studies', 'Industry trends'],
    connections: ['Head of Marketing', 'Founder', 'CEO', 'Creator', 'Community builder'],
    intents: ['Clients', 'Job offers', 'Partnerships', 'Peers to learn from'],
    motivations: ['Get clients or freelance work', 'Grow my audience', 'Build authority in my niche', 'Get hired'],
    thinking: ['Data over opinions', 'Story first', 'Contrarian', 'Practical how-to'],
    linkedinPersona: 'Thought leader', xPersona: 'Hot takes',
  },
  {
    id: 'sales', label: 'Sales / BD', blurb: 'Sales, partnerships, account management',
    pillars: ['Selling without being salesy', 'Customer stories', 'Negotiation', 'Pipeline habits', 'Career growth'],
    connections: ['CEO', 'Founder', 'Head of Marketing', 'Head of Product', 'VP Engineering'],
    intents: ['Customers', 'Partnerships', 'Peers to learn from', 'Job offers'],
    motivations: ['Get clients or freelance work', 'Build authority in my niche', 'Grow my audience', 'Get hired'],
    thinking: ['Story first', 'Asks sharp questions', 'Practical how-to', 'Long-term view'],
    linkedinPersona: 'Warm and encouraging', xPersona: 'Funny and witty',
  },
  {
    id: 'consultant', label: 'Consultant / Freelancer', blurb: 'Selling your expertise',
    pillars: ['Client lessons', 'Case studies', 'Frameworks', 'Industry trends', 'Running a solo business'],
    connections: ['Founder', 'CEO', 'CTO', 'Head of Marketing', 'Head of Product'],
    intents: ['Clients', 'Partnerships', 'Speaking invites', 'Peers to learn from'],
    motivations: ['Get clients or freelance work', 'Build authority in my niche', 'Get speaking invites', 'Grow my audience'],
    thinking: ['Practical how-to', 'Makes complex things simple', 'Story first', 'Data over opinions'],
    linkedinPersona: 'Friendly expert', xPersona: 'Sharp and direct',
  },
  {
    id: 'recruiter', label: 'Recruiter / HR', blurb: 'Talent, people, culture',
    pillars: ['Hiring advice', 'Job market trends', 'Interview tips', 'Culture', 'Career growth'],
    connections: ['Hiring manager', 'Engineering manager', 'CEO', 'Founder', 'Software engineer'],
    intents: ['Hiring talent', 'Clients', 'Partnerships', 'Peers to learn from'],
    motivations: ['Recruit for my team', 'Build authority in my niche', 'Grow my audience', 'Build a community'],
    thinking: ['Story first', 'Practical how-to', 'Asks sharp questions', 'Long-term view'],
    linkedinPersona: 'Warm and encouraging', xPersona: 'Helpful explainer',
  },
  {
    id: 'investor', label: 'Investor', blurb: 'VC, angel, operator-investor',
    pillars: ['Market theses', 'What we look for', 'Founder advice', 'Portfolio lessons', 'Industry trends'],
    connections: ['Founder', 'CEO', 'Investor', 'VC', 'Angel investor'],
    intents: ['Partnerships', 'Peers to learn from', 'Collaborators'],
    motivations: ['Build authority in my niche', 'Grow my audience', 'Build a community'],
    thinking: ['Long-term view', 'Contrarian', 'Data over opinions', 'First principles'],
    linkedinPersona: 'Industry analyst', xPersona: 'Hot takes',
  },
  {
    id: 'creator', label: 'Creator / Writer', blurb: 'Newsletters, videos, courses',
    pillars: ['Behind the scenes', 'Creative process', 'Audience growth', 'Tools I use', 'Lessons from building'],
    connections: ['Creator', 'Podcaster', 'Journalist', 'Founder', 'Community builder'],
    intents: ['Collaborators', 'Partnerships', 'Customers', 'Peers to learn from'],
    motivations: ['Grow my audience', 'Launch a product', 'Build a community', 'Learn in public'],
    thinking: ['Story first', 'Contrarian', 'Makes complex things simple', 'Learns from failures'],
    linkedinPersona: 'Storyteller', xPersona: 'Funny and witty',
  },
  {
    id: 'student', label: 'Student / Early career', blurb: 'Starting out or switching careers',
    pillars: ['What I am learning', 'Projects I built', 'Career switch', 'Internship lessons', 'Tools I use'],
    connections: ['Hiring manager', 'Recruiter', 'Software engineer', 'Engineering manager', 'Founder'],
    intents: ['Job offers', 'Mentors', 'Peers to learn from', 'Collaborators'],
    motivations: ['Get hired', 'Learn in public', 'Grow my audience', 'Find a co-founder'],
    thinking: ['Learns from failures', 'Asks sharp questions', 'Practical how-to', 'Story first'],
    linkedinPersona: 'Building in public', xPersona: 'Building in public',
  },
];

export const professionById = (id: string) => PROFESSIONS.find((p) => p.id === id);

/** The label to show / send to the AI: a known category, or what you typed under "Other". */
export const professionLabel = (v: string) => professionById(v)?.label ?? v.trim();
