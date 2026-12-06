-- Seed: US fee waiver facts from the blog posts re-checked against official pages on 2026-12-01
-- (confidence "A" rows in docs/fee-waivers/seed_us_v0.csv). Loaded as published + verified.
-- Older (B) and roundup-only (C) rows are NOT loaded here; they need checking first.
-- Run after 20261206000001_fee_waiver_database.sql. Safe to re-run (ON CONFLICT DO NOTHING).

-- ---------------------------------------------------------------------------
-- Schools
-- ---------------------------------------------------------------------------
INSERT INTO public.fee_waiver_schools (slug, name, aliases, country_code, region, city, grad_admissions_url, blog_post_slug)
VALUES
  ('university-of-wisconsin-milwaukee', 'University of Wisconsin–Milwaukee', '{UWM,"UW-Milwaukee","UW Milwaukee"}', 'US', 'Wisconsin', 'Milwaukee', 'https://uwm.edu/graduateschool/students/admission/', 'university-of-wisconsinmilwaukee-application-fee-waiver'),
  ('ball-state-university', 'Ball State University', '{BSU,"Ball State"}', 'US', 'Indiana', 'Muncie', 'https://www.bsu.edu/admissions/graduate/apply', 'ball-state-university-graduate-programs'),
  ('duke-university', 'Duke University', '{Duke}', 'US', 'North Carolina', 'Durham', 'https://gradschool.duke.edu/admissions/', 'duke-university-graduate-programs-application-fee-waiver'),
  ('university-of-washington', 'University of Washington', '{UW,"UW Seattle"}', 'US', 'Washington', 'Seattle', 'https://grad.uw.edu/prospective-students/how-to-apply/', 'university-of-washington-graduate-application-fee-waiver-policy'),
  ('carnegie-mellon-university', 'Carnegie Mellon University', '{CMU,"Carnegie Mellon"}', 'US', 'Pennsylvania', 'Pittsburgh', 'https://www.cs.cmu.edu/education/graduate-admissions', 'carnegie-mellon-university-school-of-computer-science'),
  ('westminster-university-utah', 'Westminster University (Utah)', '{"Westminster College","Westminster University"}', 'US', 'Utah', 'Salt Lake City', 'https://westminsteru.edu/admissions/graduate-admissions/', 'westminster-university-graduate-application-fee-waiver-and-funding-for-international-students'),
  ('troy-university', 'Troy University', '{Troy}', 'US', 'Alabama', 'Troy', 'https://www.troy.edu/academics/colleges-schools/graduate-school/admission-information.html', 'troy-university-graduate-admissions-application-fee-waiver-code-2026-funding-options'),
  ('tufts-university', 'Tufts University', '{Tufts}', 'US', 'Massachusetts', 'Medford', 'https://asegrad.tufts.edu/applying/requirements', 'tufts-university-graduate-admissions-application-fee-waivers-funding-support'),
  ('rice-university', 'Rice University', '{Rice}', 'US', 'Texas', 'Houston', 'https://graduate.rice.edu/', 'rice-university-graduate-admissions-application-fee-waiver-weeks'),
  ('clemson-university', 'Clemson University', '{Clemson}', 'US', 'South Carolina', 'Clemson', 'https://www.clemson.edu/admissions/graduate-admissions/apply/', 'clemson-university-graduate-school-zero-application-fee-funding-support'),
  ('ut-southwestern-medical-center', 'UT Southwestern Medical Center', '{UTSW,"UT Southwestern"}', 'US', 'Texas', 'Dallas', 'https://gsbs.utsouthwestern.edu/application-and-admissions/', 'no-application-fee-a-the-university-of-texas-southwestern-graduate-school'),
  ('university-of-south-carolina', 'University of South Carolina', '{USC,"South Carolina","UofSC"}', 'US', 'South Carolina', 'Columbia', 'https://sc.edu/study/colleges_schools/graduate_school/apply/', 'university-of-south-carolina-graduate-application-fee-waiver'),
  ('university-of-rochester', 'University of Rochester', '{Rochester,URMC,URSMD}', 'US', 'New York', 'Rochester', 'https://www.urmc.rochester.edu/education/graduate', 'university-of-rochester-app-fee-waiver'),
  ('montclair-state-university', 'Montclair State University', '{Montclair,MSU}', 'US', 'New Jersey', 'Montclair', 'https://www.montclair.edu/graduate/', 'montclair-state-university-application-fee-waiver-2026'),
  ('new-york-university', 'New York University', '{NYU}', 'US', 'New York', 'New York', 'https://www.nyu.edu/admissions/graduate-admissions.html', 'new-york-university-application-fee-waiver-2026')
ON CONFLICT (slug) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Entries (Fall 2027 cycle, verified 2026-12-01; review due 2027-06-01 via trigger
-- unless set earlier because a window closes)
-- ---------------------------------------------------------------------------
INSERT INTO public.fee_waiver_entries (
  school_id, unit_name, unit_slug, degree_levels, entry_cycle, cycle_year,
  fee_amount, fee_notes, headline_type, intl_eligible, summary, official_source_url,
  last_verified_on, review_due_on, verification_status, status, editor_notes
)
SELECT s.id, v.unit_name, v.unit_slug, v.degree_levels::TEXT[], 'Fall 2027', 2027,
       v.fee_amount::NUMERIC, v.fee_notes, v.headline_type::public.fee_waiver_type,
       v.intl_eligible::public.fee_waiver_intl, v.summary, v.official_source_url,
       DATE '2026-12-01', v.review_due_on::DATE, 'verified', 'published', v.editor_notes
FROM (VALUES
  ('university-of-wisconsin-milwaukee', 'Graduate School', 'graduate-school', '{masters,phd}', '75', 'Non-refundable; same for domestic and international. $200 international processing fee after admission.',
   'event', 'yes', 'Fee waived only for people who attended a Fall 2026 virtual info session or the in-person open house, plus a grant for prep-program alumni. No general hardship waiver.',
   'https://uwm.edu/graduateschool/students/admission/', '2027-04-01', 'Event windows closed Nov 2026; recheck for Fall 2027 events ~Sep 2027.'),
  ('ball-state-university', 'Graduate School', 'graduate-school', '{masters,phd,certificate}', '60', 'Per program; non-refundable.',
   'event', 'yes', 'Attend any graduate program information session to get a waiver code. Ball State gives no individual or hardship waivers.',
   'https://www.bsu.edu/admissions/graduate/apply', NULL, 'Fall 2027 international deadline 2027-06-15.'),
  ('duke-university', 'Graduate School', 'graduate-school', '{masters,phd}', '105', 'Non-refundable; Visa, Discover or Mastercard.',
   'code', 'yes', 'The central waiver is for US citizens and permanent residents only. International applicants can ask their department for one of a limited number of single-use codes.',
   'https://gradschool.duke.edu/admissions/application-instructions/application-fee/', NULL, NULL),
  ('university-of-washington', 'Graduate School', 'graduate-school', '{masters,phd,certificate}', '90', 'Non-refundable; Visa or MasterCard. $75 for non-matriculated.',
   'automatic', 'no', 'Financial need and McNair/PPIA waivers exclude F-1/J-1 applicants. Only the stacked-degree waiver is open to international applicants; some departments pay the fee.',
   'https://grad.uw.edu/prospective-students/how-to-apply/application-fee-waivers/', NULL, NULL),
  ('university-of-washington', 'Statistics PhD', 'statistics-phd', '{phd}', '90', NULL,
   'request', 'yes', 'PhD applicants who do not qualify for a university waiver can ask the department by email at least 14 days before the deadline.',
   'https://stat.uw.edu/academics/graduate/applying', '2027-09-01', 'Fall 2027 deadline was 2026-12-01.'),
  ('carnegie-mellon-university', 'School of Computer Science', 'school-of-computer-science', '{masters,phd}', '100', 'Per program; $80 before the 2026-11-18 early deadline (not MSE/MHCI). Credit card only.',
   'request', 'yes', 'Financial hardship or program-participant waiver requested inside the application. Open to international applicants.',
   'https://www.cs.cmu.edu/education/graduate-admissions', '2027-09-01', 'Final deadline 2026-12-09; MHCI 2027-01-15.'),
  ('westminster-university-utah', 'Graduate Admissions', 'graduate-admissions', '{masters,doctorate}', '0', 'Free for all graduate programs except DNP-NA ($50).',
   'no_fee', 'yes', 'No application fee for almost all graduate programs, including for international applicants.',
   'https://westminsteru.edu/admissions/graduate-admissions/', NULL, NULL),
  ('troy-university', 'Graduate School', 'graduate-school', '{masters,doctorate}', '50', 'Non-refundable (2026–2027 fee schedule).',
   'none', 'no', 'No public waiver code right now; the old TU12 code expired on 12 Sep 2025. Troy sometimes waives the fee at open-house events, so ask admissions.',
   'https://helpdesk.troy.edu/TDClient/1924/Portal/KB/ArticleDet?ID=44435', NULL, 'Watch for new open-house codes.'),
  ('tufts-university', 'School of Engineering (master''s and certificates)', 'engineering-masters', '{masters,certificate}', '85', 'Fee waived for all 2027 entry terms (effective 2026-10-03).',
   'automatic', 'yes', 'Engineering master''s and graduate certificate applications for 2027 entry are free for everyone, including international applicants.',
   'https://asegrad.tufts.edu/applying/requirements', NULL, 'Time-boxed to 2027 entry; recheck for 2028.'),
  ('tufts-university', 'Arts & Sciences and Engineering PhD', 'arts-sciences-and-engineering-phd', '{masters,phd}', '85', 'Non-refundable; card or US e-check.',
   'request', 'yes', 'Need-based waiver form open to domestic and international applicants, decided case by case.',
   'https://asegrad.tufts.edu/applying/application-fee-waivers', NULL, NULL),
  ('rice-university', 'Doctoral programs', 'doctoral-programs', '{phd}', '85', 'Non-refundable.',
   'event', 'yes', 'Fee Waiver Weeks: doctoral applicants worldwide with a 3.0 GPA could request a waiver from 14 Oct to 1 Nov 2026. Closed for Fall 2027; expected again around mid-October 2027.',
   'https://graduate.rice.edu/application-fee-waiver-weeks', '2027-09-15', 'Not for master''s or Jones School programs.'),
  ('rice-university', 'Computer Science PhD', 'computer-science-phd', '{phd}', '0', NULL,
   'no_fee', 'yes', 'No application fee for the CS PhD.',
   'https://csweb.rice.edu/academics/graduate-programs/admission/graduate-program-application', NULL, 'Deadline 2027-01-01.'),
  ('rice-university', 'Electrical & Computer Engineering PhD', 'electrical-computer-engineering-phd', '{phd}', '85', 'Fee waived for the ECE PhD.',
   'automatic', 'yes', 'The ECE PhD application fee is waived.',
   'https://eceweb.rice.edu/academics/graduate-programs/graduate-admissions', NULL, 'Deadline Dec 21 (late Jan 1).'),
  ('clemson-university', 'Graduate School', 'graduate-school', '{masters,phd}', '0', 'Ignore old department PDFs showing $80/$90.',
   'no_fee', 'yes', 'No application fee for any graduate program, including for international applicants.',
   'https://www.clemson.edu/admissions/graduate-admissions/apply/', NULL, NULL),
  ('ut-southwestern-medical-center', 'Graduate School of Biomedical Sciences', 'graduate-school-of-biomedical-sciences', '{phd}', '0', NULL,
   'no_fee', 'yes', 'No application fee for anyone. Basic Sciences PhD deadline 1 Dec; Clinical Psychology 6 Nov.',
   'https://gsbs.utsouthwestern.edu/application-and-admissions/', NULL, NULL),
  ('university-of-south-carolina', 'Graduate School', 'graduate-school', '{masters,phd}', '50', 'Reinstated 2026-08-01; per primary application.',
   'none', 'no', 'The $50 fee came back on 1 Aug 2026 and the Graduate School does not grant individual waivers.',
   'https://sc.edu/study/colleges_schools/graduate_school/apply/', NULL, NULL),
  ('university-of-south-carolina', 'Moore School of Business', 'moore-school-of-business', '{masters,phd,mba}', '108', '$50 Graduate School fee + $58 Moore School fee.',
   'none', 'no', 'No fee waivers for most applicants; codes only for partner, exchange, military and employee groups.',
   'https://sc.edu/study/colleges_schools/moore/apply/index.php', NULL, NULL),
  ('university-of-rochester', 'School of Medicine & Dentistry PhD', 'medicine-dentistry-phd', '{phd}', '60', 'Epidemiology and HSRP PhDs use SOPHAS ($100, not waivable).',
   'automatic', 'yes', 'Fee automatically waived for PhD applications submitted by 15 Nov (closed for Fall 2027). After that, hardship waivers by email.',
   'https://www.urmc.rochester.edu/education/graduate/application-deadlines', '2027-09-15', 'Final deadline 2026-12-01; rolling to 2027-01-01 in some programs.'),
  ('montclair-state-university', 'Graduate Admissions', 'graduate-admissions', '{masters,phd}', '60', 'Non-refundable; wire transfer available for international applicants.',
   'event', 'unclear', 'Info-session waiver not confirmed for 2027. Some program sessions (e.g. MSW) waive the fee only for that program; email graduate@montclair.edu before paying.',
   'https://www.montclair.edu/graduate/how-to-apply/financial-information/', NULL, 'Fall 2027 international deadline 2027-06-01.'),
  ('new-york-university', 'Tandon School of Engineering', 'tandon-school-of-engineering', '{masters,phd}', '90', 'Credit card.',
   'request', 'yes', 'Financial hardship waiver requested by email; also veterans, Peace Corps, AmeriCorps and Tandon Bridge.',
   'https://engineering.nyu.edu/admissions/graduate/apply/requirements', NULL, NULL),
  ('new-york-university', 'Wagner Graduate School of Public Service', 'wagner', '{masters,phd}', NULL, 'Fee not shown on general pages ($85 for PhD and Online MHA).',
   'automatic', 'yes', 'Everyone who must submit an international credential evaluation gets the fee waived automatically after submitting.',
   'https://wagner.nyu.edu/faq/can-i-have-my-application-fee-waived', NULL, NULL),
  ('new-york-university', 'School of Professional Studies', 'school-of-professional-studies', '{masters}', '95', NULL,
   'event', 'yes', 'Attendees of select admissions events get an automatic waiver; hardship waivers by email.',
   'https://www.sps.nyu.edu/homepage/admissions/admissions-criteria-and-deadlines/general-graduate-admissions-criteria.html', NULL, NULL),
  ('new-york-university', 'Steinhardt', 'steinhardt', '{masters,phd}', NULL, 'Fee shown in the portal.',
   'request', 'yes', 'Financial hardship and Fulbright/IIE-sponsored categories in the application.',
   'https://steinhardt.nyu.edu/admissions/how-apply/graduate-students/application-fee-waivers', NULL, NULL),
  ('new-york-university', 'Graduate School of Arts and Science', 'gsas', '{masters,phd}', NULL, 'Fee shown in the portal.',
   'request', 'no', 'The general waiver is built for US citizens and permanent residents; most international applicants will not qualify.',
   'https://gsas.nyu.edu/admissions/arc/application-policies.html', NULL, NULL)
) AS v(school_slug, unit_name, unit_slug, degree_levels, fee_amount, fee_notes, headline_type, intl_eligible, summary, official_source_url, review_due_on, editor_notes)
JOIN public.fee_waiver_schools s ON s.slug = v.school_slug
ON CONFLICT (school_id, unit_slug, cycle_year) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Routes
-- ---------------------------------------------------------------------------
INSERT INTO public.fee_waiver_routes (
  entry_id, waiver_type, title, eligibility, intl_eligible, nationality_notes, how_to_get,
  event_name, opens_on, closes_on, apply_by, deadline_rule, limit_note,
  source_type, source_url, last_verified_on, sort_order
)
SELECT e.id, v.waiver_type::public.fee_waiver_type, v.title, v.eligibility, v.intl_eligible::public.fee_waiver_intl,
       v.nationality_notes, v.how_to_get, v.event_name, v.opens_on::DATE, v.closes_on::DATE, v.apply_by::DATE,
       v.deadline_rule, v.limit_note, v.source_type::public.fee_waiver_source_type, v.source_url,
       DATE '2026-12-01', v.sort_order::INTEGER
FROM (VALUES
  -- UWM
  ('university-of-wisconsin-milwaukee', 'graduate-school', 'event', 'Virtual information session waiver',
   'Registered for and attended a Graduate School virtual info session between 22 Sep and 3 Nov 2026.', 'yes',
   'Not restricted to US citizens in UWM''s waiver document, but UWM does not say so in plain words.',
   'Create the application between 15 Aug 2026 and 31 Mar 2027 with the same name and email used for the session, submit by 31 Mar 2027, and do not pay. Applied within 5 business days.',
   'Graduate School virtual information sessions', '2026-09-22', '2026-11-03', '2027-03-31', NULL, 'One application per person, for a program featured in the sessions.',
   'event_page', 'https://uwm.edu/graduateschool/wp-content/uploads/sites/646/2026/09/Virtual-Information-Session-Fee-Waiver-Fall-2026.pdf', '1'),
  ('university-of-wisconsin-milwaukee', 'graduate-school', 'event', 'Open House waiver',
   'Attended the in-person Graduate School Open House in Milwaukee (last held 5 Nov 2026).', 'unclear',
   'In person only.', 'Same application window: 15 Aug 2026 to 31 Mar 2027.',
   'Graduate School Open House', NULL, '2026-11-05', '2027-03-31', NULL, NULL,
   'event_page', 'https://uwm.edu/graduateschool/openhouse/', '2'),
  ('university-of-wisconsin-milwaukee', 'graduate-school', 'partner_program', 'Application Fee Grant for preparation programs',
   'Participants in Amgen Scholars, NSF REU, Mellon Mays, PPIA Junior Summer Institute, Big Ten SROP and similar programs.', 'unclear',
   'UWM does not say whether international applicants qualify.',
   'Request it inside the application and upload a signed letter from the program.',
   NULL, NULL, NULL, NULL, 'At least 10 business days before your program deadline.', 'Limited number of grants.',
   'official_page', 'https://uwm.edu/graduateschool/students/financial-support/panthera-application-fee-grant/', '3'),
  -- Ball State
  ('ball-state-university', 'graduate-school', 'event', 'Graduate program information session waiver',
   'Anyone who attends a Ball State graduate program information session.', 'yes', NULL,
   'Register on the Virtual Sessions page, attend, then use the waiver code you receive at the payment step. Do not pay first.',
   'Graduate program information sessions', NULL, NULL, NULL, 'Before submitting your application.', NULL,
   'event_page', 'https://admissions.bsu.edu/portal/gradsession', '1'),
  -- Duke
  ('duke-university', 'graduate-school', 'request', 'Graduate School fee waiver',
   'US citizens and permanent residents who are low-income, US military/veterans, or took part in a listed program.', 'no',
   'Not open to international applicants.', 'Select your program, then complete the Fee Waiver page in the application; allow up to 5 hours.',
   NULL, NULL, NULL, NULL, 'Before your program deadline.', 'Limited; first come, first served.',
   'official_page', 'https://gradschool.duke.edu/admissions/application-instructions/application-fee/', '2'),
  ('duke-university', 'graduate-school', 'code', 'Departmental waiver code',
   'Applicants who do not meet the central rules; each department has a limited number.', 'yes', NULL,
   'Email your department (Director of Graduate Studies or coordinator). If approved, enter the single-use code on the Fee Waiver page.',
   NULL, NULL, NULL, NULL, 'Available from later in the fall; ask early.', 'Limited per department.',
   'official_page', 'https://gradschool.duke.edu/admissions/application-instructions/application-fee/', '1'),
  -- UW
  ('university-of-washington', 'graduate-school', 'request', 'Financial need or McNair/PPIA waiver',
   'US citizens, permanent residents and undocumented applicants within income limits; McNair and PPIA participants.', 'no',
   'F-1 and J-1 applicants are not eligible.', 'Submit the application, do not pay, then choose "Request an Application Fee Waiver" in the Status Portal.',
   NULL, NULL, NULL, NULL, 'At least 7 days before your program deadline.', NULL,
   'official_page', 'https://grad.uw.edu/prospective-students/how-to-apply/application-fee-waivers/', '2'),
  ('university-of-washington', 'graduate-school', 'automatic', 'Stacked Graduate Degree waiver',
   'Applicants to programs in the same approved stacked-degree pathway pay only one fee.', 'yes', NULL,
   'Select the stacked degree or certificates, answer "Yes" to the stackable certificate question, submit and do not pay. Reviewed in 1–2 business days.',
   NULL, NULL, NULL, NULL, 'At least 7 days before your program deadline.', NULL,
   'official_page', 'https://grad.uw.edu/prospective-students/how-to-apply/application-fee-waivers/', '1'),
  ('university-of-washington', 'statistics-phd', 'request', 'Department of Statistics waiver',
   'PhD applicants who do not qualify for a university waiver.', 'yes', NULL,
   'Email StatPhDadv@stat.uw.edu with a short justification and an unofficial transcript.',
   NULL, NULL, NULL, NULL, 'At least 14 days before the deadline.', NULL,
   'official_page', 'https://stat.uw.edu/academics/graduate/applying', '1'),
  -- CMU
  ('carnegie-mellon-university', 'school-of-computer-science', 'request', 'Financial hardship or program participant waiver',
   'Applicants for whom the fee is a financial hardship, or participants of programs named in the application.', 'yes', NULL,
   'Choose the waiver type inside the application before the payment step and add the evidence it asks for.',
   NULL, NULL, NULL, '2026-12-09', 'Request well before the 9 Dec 2026 (3 p.m. EST) final deadline.', NULL,
   'application_portal', 'https://www.cs.cmu.edu/education/graduate-admissions', '1'),
  -- Westminster
  ('westminster-university-utah', 'graduate-admissions', 'no_fee', 'No application fee',
   'All graduate programs except DNP-NA.', 'yes', 'International students can apply to any in-person graduate program.',
   'Apply online; there is nothing to request.', NULL, NULL, NULL, NULL, NULL, NULL,
   'official_page', 'https://westminsteru.edu/admissions/graduate-admissions/', '1'),
  -- Troy
  ('troy-university', 'graduate-school', 'none', 'No current waiver code',
   'The TU12 code expired on 12 Sep 2025. Troy says it waives the fee during certain open-house events and for some military and partner groups.', 'no', NULL,
   'Email Troy admissions to ask whether any event code is available for your intake.', NULL, NULL, NULL, NULL, NULL, NULL,
   'official_page', 'https://helpdesk.troy.edu/TDClient/1924/Portal/KB/ArticleDet?ID=44435', '1'),
  -- Tufts
  ('tufts-university', 'engineering-masters', 'automatic', '2027 Engineering master''s fee waiver',
   'All new applicants to School of Engineering master''s or graduate certificate programs for 2027 entry terms.', 'yes', NULL,
   'Apply as normal; the fee is not charged.', NULL, '2026-10-03', NULL, NULL, 'Any 2027 entry term.', NULL,
   'official_page', 'https://asegrad.tufts.edu/applying/requirements', '1'),
  ('tufts-university', 'arts-sciences-and-engineering-phd', 'request', 'Need-based fee waiver',
   'Domestic and international applicants with financial need, case by case.', 'yes', NULL,
   'Complete the fee waiver request form with the documents it lists and wait for a decision before paying.',
   NULL, NULL, NULL, NULL, 'No official date; send at least two weeks before your deadline.', NULL,
   'official_page', 'https://gradase.admissions.tufts.edu/register/AppFeeWaiverRequest', '1'),
  ('tufts-university', 'arts-sciences-and-engineering-phd', 'partner_program', 'Service and partner program waiver',
   'AmeriCorps, Peace Corps, Teach For America, Leadership Alliance, McNair, US Armed Forces, NESCAC seniors/recent grads, recent Tufts grads.', 'unclear', NULL,
   'Select the option in the application and email a verification letter.', NULL, NULL, NULL, NULL, NULL, NULL,
   'official_page', 'https://asegrad.tufts.edu/applying/application-fee-waivers', '2'),
  -- Rice
  ('rice-university', 'doctoral-programs', 'event', 'Doctoral Application Fee Waiver Weeks',
   'Doctoral applicants anywhere in the world with a GPA of 3.0/4.0 or equivalent. Not master''s or Jones School programs.', 'yes', NULL,
   'Fill in the request form during the window with the same email you apply with; one request covers all Rice PhD applications.',
   'Fee Waiver Weeks', '2026-10-14', '2026-11-01', '2026-11-27', NULL, 'Limited; stops when waivers run out.',
   'official_page', 'https://graduate.rice.edu/application-fee-waiver-weeks', '1'),
  ('rice-university', 'computer-science-phd', 'no_fee', 'No application fee',
   'All CS PhD applicants.', 'yes', NULL, 'Apply by 1 Jan 2027.', NULL, NULL, NULL, '2027-01-01', NULL, NULL,
   'official_page', 'https://csweb.rice.edu/academics/graduate-programs/admission/graduate-program-application', '1'),
  ('rice-university', 'electrical-computer-engineering-phd', 'automatic', 'ECE PhD fee waived',
   'All ECE PhD applicants.', 'yes', NULL, 'Apply by 21 Dec (late deadline 1 Jan).', NULL, NULL, NULL, '2027-01-01', NULL, NULL,
   'official_page', 'https://eceweb.rice.edu/academics/graduate-programs/graduate-admissions', '1'),
  -- Clemson
  ('clemson-university', 'graduate-school', 'no_fee', 'No application fee',
   'All graduate applicants, master''s and doctoral.', 'yes', NULL, 'Apply in the graduate portal; there is no payment step.',
   NULL, NULL, NULL, NULL, NULL, NULL, 'application_portal', 'https://gradapply.clemson.edu/apply/', '1'),
  -- UT Southwestern
  ('ut-southwestern-medical-center', 'graduate-school-of-biomedical-sciences', 'no_fee', 'No application fee',
   'All applicants, domestic and international.', 'yes', NULL, 'Submit the online application; nothing to request.',
   NULL, NULL, NULL, NULL, NULL, NULL, 'official_page', 'https://gsbs.utsouthwestern.edu/application-and-admissions/', '1'),
  -- South Carolina
  ('university-of-south-carolina', 'graduate-school', 'none', 'No fee waivers',
   'The Graduate School does not grant individual fee waiver requests.', 'no', NULL, NULL,
   NULL, NULL, NULL, NULL, NULL, NULL, 'official_page', 'https://sc.edu/study/colleges_schools/graduate_school/apply/', '1'),
  ('university-of-south-carolina', 'moore-school-of-business', 'none', 'No fee waivers for most applicants',
   'Fee payment codes only for partner double-degree/exchange applicants, US military and veterans, and USC employees.', 'no', NULL, NULL,
   NULL, NULL, NULL, NULL, NULL, NULL, 'official_page', 'https://sc.edu/study/colleges_schools/moore/apply/index.php', '1'),
  -- Rochester URSMD
  ('university-of-rochester', 'medicine-dentistry-phd', 'automatic', 'Early submission waiver',
   'Any PhD application submitted by 15 November (except SOPHAS programs).', 'yes', NULL,
   'Submit the complete application by 15 Nov; no code or email needed.', NULL, NULL, '2026-11-15', '2026-11-15', NULL, NULL,
   'official_page', 'https://www.urmc.rochester.edu/education/graduate/application-deadlines', '1'),
  ('university-of-rochester', 'medicine-dentistry-phd', 'request', 'Financial hardship waiver',
   'Applicants for whom the $60 fee is a real hardship.', 'unclear', 'Criteria and international eligibility not published.',
   'Email gradadm@urmc.rochester.edu with the subject "application fee waiver request" before paying.',
   NULL, NULL, NULL, NULL, 'Before the 1 Dec deadline.', NULL,
   'official_page', 'https://www.urmc.rochester.edu/education/graduate/application-deadlines', '2'),
  -- Montclair
  ('montclair-state-university', 'graduate-admissions', 'event', 'Program information session waiver',
   'Some program sessions (e.g. MSW) waive the fee, only for applicants to that program. A general event waiver is not confirmed for 2027.', 'unclear', NULL,
   'Check the event registration page for waiver wording, attend live with the email you will apply with, and email graduate@montclair.edu before paying.',
   'Graduate admissions events', NULL, NULL, NULL, NULL, 'Program-specific.',
   'event_page', 'https://graduate.montclair.edu/portal/graduate-events', '1'),
  -- NYU
  ('new-york-university', 'tandon-school-of-engineering', 'request', 'Financial hardship waiver',
   'Applicants for whom the fee is a financial hardship; also US veterans, returning Peace Corps/AmeriCorps and Tandon Bridge completers.', 'yes', NULL,
   'Email Tandon graduate admissions before submitting.', NULL, NULL, NULL, NULL, 'Before submitting.', NULL,
   'official_page', 'https://engineering.nyu.edu/admissions/graduate/apply/requirements', '1'),
  ('new-york-university', 'wagner', 'automatic', 'International credential evaluation waiver',
   'All applicants required to submit an international credential evaluation (NACES).', 'yes', NULL,
   'Submit the application and evaluation; the waiver is applied once the report is confirmed. Do not pay first.',
   NULL, NULL, NULL, NULL, NULL, NULL, 'official_page', 'https://wagner.nyu.edu/faq/can-i-have-my-application-fee-waived', '1'),
  ('new-york-university', 'wagner', 'request', 'Financial hardship waiver',
   'Applicants with financial hardship.', 'yes', NULL, 'Indicate it in the financial aid section, submit, and wait for an email decision.',
   NULL, NULL, NULL, NULL, NULL, NULL, 'official_page', 'https://wagner.nyu.edu/faq/can-i-have-my-application-fee-waived', '2'),
  ('new-york-university', 'school-of-professional-studies', 'event', 'Admissions event waiver',
   'Attendees of select SPS admissions events.', 'yes', NULL, 'Attend an eligible event on the SPS events calendar; the waiver is automatic.',
   'SPS admissions events', NULL, NULL, NULL, NULL, NULL,
   'official_page', 'https://www.sps.nyu.edu/homepage/admissions/admissions-criteria-and-deadlines/general-graduate-admissions-criteria.html', '1'),
  ('new-york-university', 'school-of-professional-studies', 'request', 'Financial hardship waiver',
   'Applicants with financial hardship.', 'yes', NULL, 'Email sps.feewaiver@nyu.edu with a written request and supporting documents.',
   NULL, NULL, NULL, NULL, 'Before submitting the application.', NULL,
   'official_page', 'https://www.sps.nyu.edu/homepage/admissions/admissions-criteria-and-deadlines/general-graduate-admissions-criteria.html', '2'),
  ('new-york-university', 'steinhardt', 'request', 'Financial hardship or sponsored student waiver',
   'Applicants for whom the fee is a financial hardship, and Fulbright/IIE-sponsored students.', 'yes', NULL,
   'Select the group in the application''s Additional Information section and upload supporting documents.',
   NULL, NULL, NULL, NULL, NULL, NULL, 'official_page', 'https://steinhardt.nyu.edu/admissions/how-apply/graduate-students/application-fee-waivers', '1'),
  ('new-york-university', 'gsas', 'request', 'GSAS fee waiver',
   'US citizens, permanent residents or DACA with a 3.0 GPA and proof such as a Pell Grant or GRE Fee Reduction Certificate.', 'no',
   'Most international applicants will not qualify.', 'Email gsas.admissions@nyu.edu.',
   NULL, NULL, NULL, NULL, 'At least 10 days before your deadline.', NULL,
   'official_page', 'https://gsas.nyu.edu/admissions/arc/application-policies.html', '1')
) AS v(school_slug, unit_slug, waiver_type, title, eligibility, intl_eligible, nationality_notes, how_to_get,
       event_name, opens_on, closes_on, apply_by, deadline_rule, limit_note, source_type, source_url, sort_order)
JOIN public.fee_waiver_schools s ON s.slug = v.school_slug
JOIN public.fee_waiver_entries e ON e.school_id = s.id AND e.unit_slug = v.unit_slug AND e.cycle_year = 2027
ON CONFLICT (entry_id, title) DO NOTHING;

-- Quick check after running:
--   SELECT s.name, e.unit_name, e.fee_amount, e.headline_type, e.intl_eligible, e.review_due_on, count(r.id) AS routes
--   FROM fee_waiver_entries e JOIN fee_waiver_schools s ON s.id = e.school_id
--   LEFT JOIN fee_waiver_routes r ON r.entry_id = e.id
--   GROUP BY 1,2,3,4,5,6 ORDER BY 1,2;
-- Expected: 15 schools, 24 entries, 32 routes.
