/**
 * Career & Jobs: an experience level on each opening, and a few starter listings saved as
 * hidden drafts (only when there are no openings yet). Drafts never show on /careers until
 * an admin reviews them and turns on "Show on the careers page".
 */
export const LEVELS = ['entry', 'mid', 'senior', 'lead'];

const STARTERS = [
  {
    slug: 'senior-software-engineer',
    title: 'Senior Software Engineer',
    department: 'Software Engineering / IT',
    location: 'Lagos',
    employment_type: 'full_time',
    level: 'lead',
    summary: 'Lead the build of our website, app and payment systems.',
    description: `Own the code behind our website, mobile app and the systems that sell airtime, data and power tokens.

What you'll do
- Build and ship features across the website, app and API
- Keep payments and purchases fast and reliable
- Review code and guide other engineers

What we're looking for
- 5+ years building web or mobile products
- Strong JavaScript (Node.js and React)
- Experience with payments or high-volume systems is a plus`,
  },
  {
    slug: 'customer-service-specialist',
    title: 'Customer Service Specialist',
    department: 'Customer Support',
    location: 'Ogba, Ikeja, Lagos',
    employment_type: 'part_time',
    level: 'entry',
    summary: 'Help customers with purchases, wallet funding and their accounts.',
    description: `Be the friendly voice of The Nine Energy on chat, phone and email.

What you'll do
- Answer customer questions and solve purchase issues
- Follow up on tickets until they're resolved
- Share feedback with the team to improve the service

What we're looking for
- Clear written and spoken English
- Patience and a problem-solving attitude
- Experience in customer support is a plus`,
  },
  {
    slug: 'field-sales-agent',
    title: 'Field Sales Agent',
    department: 'Sales',
    location: 'Abuja',
    employment_type: 'contract',
    level: 'mid',
    summary: 'Grow our network of agents and business customers.',
    description: `Bring new agents, shops and businesses onto The Nine Energy.

What you'll do
- Visit shops and businesses and sign them up
- Train new agents to sell on the platform
- Report on sales and customer feedback

What we're looking for
- 2+ years in field sales
- Good knowledge of your area
- A smartphone and willingness to travel`,
  },
];

const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export async function up(knex) {
  await knex.schema.alterTable('job_openings', (t) => {
    t.enu('level', LEVELS).nullable();
  });
  const [{ n }] = await knex('job_openings').count({ n: '*' });
  if (Number(n) > 0) return;
  await knex('job_openings').insert(
    STARTERS.map((s, i) => ({
      ...s,
      apply_on_site: true,
      is_published: false,
      sort: i,
      closes_on: inDays(60),
    })),
  );
}

export async function down(knex) {
  await knex('job_openings')
    .whereIn(
      'slug',
      STARTERS.map((s) => s.slug),
    )
    .where({ is_published: false })
    .del();
  await knex.schema.alterTable('job_openings', (t) => t.dropColumn('level'));
}
