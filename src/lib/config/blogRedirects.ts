/**
 * Merged duplicate blog posts: old slug -> slug of the post it was merged into.
 * Served as 301s from hooks.server.ts (vercel.json is not used on Cloudflare).
 */
export const BLOG_REDIRECTS: Record<string, string> = {
	'duke-university-graduate-programs-application-fee-waiver-for-students-facing-economic-stress': 'duke-university-graduate-programs-application-fee-waiver',
	'carnegie-mellon-university-mscs-application-fee-waiver': 'carnegie-mellon-university-school-of-computer-science',
	'rice-university-graduate-admissions-2026': 'rice-university-graduate-admissions-application-fee-waiver-weeks',
	'university-of-rochester-application-fee-waiver-for-all-applicants': 'uni-rochester-app-waiver-international',
	'university-of-rochester-simon-business-school': 'university-of-rochester-simon-business-school-application-fee-waiver-for-international-students',
	'emory-university-laney-graduate-school-application-fee-waivers-available': 'emory-university-graduate-school-application-fee-waivers',
	'ball-state-university-graduate-programs-apply-with-a-fee-waiver-in-2025': 'ball-state-university-graduate-programs',
	'michigan-technological-university-no-application-fee': 'michigan-technological-university-graduate-application-fee-waiver',
	'university-of-dayton-graduate-admission-and-fee-waiver': 'university-of-dayton-graduate-application-fee-waiver-guide',
	'boston-university-college-of-engineering-fee-waiver': 'boston-university-graduate-application-fee-waiver-guide',
};
