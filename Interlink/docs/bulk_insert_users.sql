-- Bulk User Import (64 users; excludes UI-created managers on Rows 4, 10, 26, 35)
-- Temporary password for all 64 users: welcome@123
-- Generated per docs/Client_Data_Cleanup_Report.md

START TRANSACTION;

INSERT INTO users (
  name, username, email, password, role,
  organization_id, company_id, user_type_id, mob_no, date_of_join,
  device_verification_required, active, department_id, designation, manager_id, employee_code
) VALUES
('DAXESH P SHAH', 'daxesh.shah', 'ecsaccount4@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '8160655406', '2024-10-10', 1, 1, 34, 'Account Executive', NULL, '1498'),
('PRASHNAT S AMIN', 'prashnat.amin', 'bbi.account3@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 13, 2, '9725862997', '2025-02-03', 1, 1, 37, 'Jr Account Excutive', NULL, '356'),
('PANJABI NILESHKUMAR DILIPSINH', 'panjabi.dilipsinh', 'panjabi.nilesh@yahoo.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 13, 2, '9909532507', '2011-08-01', 1, 1, 37, 'Office Assistant', NULL, '509'),
('JIGARKUMAR NANDKISHOR SHAH', 'jigarkumar.shah', 'ecsaccount@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9898246555', '2026-06-22', 1, 1, 15, 'Sr. Account Executive', NULL, '1606'),
('VASANT KANJIBHAI PATEL', 'vasant.patel', 'vasant@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9879611671', '1987-09-01', 1, 1, 15, 'Account Head', NULL, '1'),
('NILESHKUMAR S PATEL', 'nileshkumar.patel', 'bbi.account1@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 14, 2, '7600622029', '2016-03-02', 1, 1, 39, 'Sr Account Executive', NULL, '218'),
('DHARMESH LALITCHANDRA PATEL', 'dharmesh.patel', 'ecsaccount1@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9725445311', '2010-01-01', 1, 1, 15, 'Assistant Manager (F & A)', NULL, '142'),
('VILAS ARVIND BHIDE', 'vilas.bhide', 'mkt@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '7096914669', '2016-10-01', 1, 1, 17, 'Manager', NULL, '678'),
('MEHUL JAGDISHBHAI PAINTER', 'mehul.painter', 'ecsaccount3@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9624127012', '2016-12-01', 1, 1, 15, 'Sr. Accounts Executive', NULL, '688'),
('VAIBHAV ASHOKBHAI SHAH', 'vaibhav.shah', 'mktecs6@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '8085888704', '2018-06-18', 1, 1, 17, 'Marketing Manager', NULL, '789'),
('DHRUV BHARATKUMAR SONEJI', 'dhruv.soneji', 'ecsaccount1@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9925961313', '2019-08-01', 1, 1, 15, 'Sr. Accounts Executive', NULL, '883'),
('MADHUR JAYESH DALAL', 'madhur.dalal', 'ecsaccount2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '8866125031', '2021-01-01', 1, 1, 15, 'Account Manager', NULL, '957'),
('MITESH M PATEL', 'mitesh.patel', 'ecsaccount1@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '9723192166', '2008-04-01', 1, 1, 34, 'Sr.Account Executive', NULL, '37'),
('JYOTIKA D PATIL', 'jyotika.patil', 'Ecsaccount@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '8487825981', '2020-03-01', 1, 1, 34, 'Sr.Account Executive', NULL, '1302'),
('JAYESH P AMIN', 'jayesh.amin', 'jayesh@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 14, 2, '9879611682', '2010-07-01', 1, 1, 40, 'HR Head', NULL, '173'),
('SURESH R. PATEL', 'suresh.patel', 'sureshpatel@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 14, 2, '9879611720', '2014-10-01', 1, 1, 41, 'Account Executive (Bank)', NULL, '200'),
('PATHIK GAGAN VISHANA', 'pathik.vishana', 'mktksp2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '7016701279', '2021-01-01', 1, 1, 35, 'Marketing Manager', NULL, '1308'),
('VINODKUMAR CHHANNURAV THORVE', 'vinodkumar.thorve', 'mktecs2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9898712588', '2023-12-01', 1, 1, 17, 'Marketing Manager', NULL, '1238'),
('PARTH RAMESHBHAI DARJI', 'parth.darji', 'mktecs11@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9725982247', '2023-12-01', 1, 1, 17, 'Marketing Executive', NULL, '1239'),
('PRIYANSH RAKESH CHAUHAN', 'priyansh.chauhan', 'mktecs3@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '7575838056', '2024-01-01', 1, 1, 17, 'Marketing Executive', NULL, '1246'),
('MITA BISWANATH PAL', 'mita.pal', 'mkt@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '9727501529', '2010-07-01', 1, 1, 35, 'Marketing Manager', NULL, '139'),
('KAUSHAL JAYESHBHAI MEHTA', 'kaushal.mehta', 'mktksp3@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '9773204033', '2023-04-01', 1, 1, 35, 'Trainee', NULL, '1430'),
('AVANISH R SHAH', 'avanish.shah', 'bmd.mkt2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 13, 2, '8849430452', '2023-04-01', 1, 1, 38, 'Marketing Executive', NULL, '4123'),
('FORAM CHANDRAVADAN PRAJAPATI', 'foram.prajapati', 'digital@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '9328295933', '2025-04-22', 1, 1, 35, 'Digital Marketing Executive', NULL, '1571'),
('PRATHAM ASHOK HANDE', 'pratham.hande', 'mktecs15@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 11, 2, '6351332059', '2025-05-05', 1, 1, 32, 'Marketing Assistant', NULL, '1454'),
('ZEEL RAMGOPAL SHAH', 'zeel.shah', 'ecsaccount4@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '8347227899', '2025-09-09', 1, 1, 34, 'Account Assistant', NULL, '1591'),
('RESHMA GIRISHKUMAR MODY', 'reshma.mody', 'Bbi.account@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 14, 2, '9879611741', '2000-02-10', 1, 1, 39, 'Account Manager', NULL, '276'),
('DHARMENDRA D VALMIKI', 'dharmendra.valmiki', 'bbi.account2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 14, 2, '7600622029', '2022-12-08', 1, 1, 39, 'Jr Account Excutive', NULL, '299'),
('PIYUSH SHRAVANKUMAR BANSAL', 'piyush.bansal', 'mktecs17@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '7073858517', '2026-01-05', 1, 1, 17, 'Marketing Executive', NULL, '1517'),
('SHYAM ATULBHAI GOHEL', 'shyam.gohel', 'mktecs@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 12, 2, '6352854025', '2026-02-02', 1, 1, 35, 'Marketing Trainee', NULL, '1603'),
('CHAITANYA YOGENDRAKUMAR JOSHI', 'chaitanya.joshi', 'mktecs19@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9016135204', '2026-02-23', 1, 1, 22, 'Marketing Trainee', NULL, '1676'),
('MUKESH RAMCHANDRABHAI BRAHMBHATT', 'mukesh.brahmbhatt', 'bmd.excise@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 13, 2, '9979493280', '2011-12-01', 1, 1, 37, 'Account Assistant', NULL, '619'),
('CHIRAG JAYESHBHAI SHETH', 'chirag.sheth', 'bmd.account@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 13, 2, '9725332308', '2022-09-22', 1, 1, 37, 'Account Executive', NULL, '5038'),
('AJAYKUMAR CHANDRAKANT PANCHAL', 'ajaykumar.panchal', 'ajay@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 13, 2, '9824107329', '1998-11-01', 1, 1, 37, 'Accounts Manager', NULL, '616'),
('CHETAN SHIVAJI SABLE', 'chetan.sable', 'mktecs8@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9561293963', '2026-06-22', 1, 1, 17, 'ASS. Marketing Manager', NULL, '1605'),
('HARSH BHARTBHAI SHARMA', 'harsh.sharma', 'mktecs13@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '8735855420', '2026-07-01', 1, 1, 17, 'Assistant Manager', NULL, '1642'),
('NEEL DHIRAJBHAI PADHIYAR', 'neel.padhiyar', 'mktecs14@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '7016776782', '2026-07-14', 1, 1, 18, 'Sales Executive', NULL, '1653'),
('TIRTH SUNILKUMAR SHAH', 'tirth.shah', 'ecsaccount5@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9409289207', '2026-08-10', 1, 1, 16, 'Assistant Manager', NULL, '1656'),
('MADHAVI DILESHBHAI LAKHANI', 'madhavi.lakhani', 'ecs.dispatch2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9825393725', '2026-09-01', 1, 1, 19, 'Exim Executive', NULL, '1672'),
('AVINASH MAHESHBHAI PARMAR', 'avinash.parmar', 'mktecs7@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 11, 2, '8758767470', '2026-09-01', 1, 1, 33, 'Sales Manager', NULL, '1677'),
('PAVAN TRILOKI PRAJAPATI', 'pavan.prajapati', 'cs@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9662583423', '2026-10-01', 1, 1, 20, 'Company Secretary', NULL, '1681'),
('GAYATRI DIVYESH PATEL', 'gayatri.patel', 'mktecs20@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 9, 2, '9558706090', '2026-10-01', 1, 1, 17, 'Marketing Executive', NULL, '1682'),
('SONUKUMAR BALINDRA SHAH', 'sonukumar.shah', 'sonukumar.shah@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9574661139', '2021-09-01', 1, 1, 23, 'Quality Engineer', NULL, '1029'),
('RAJ MUKESHKUMAR SONI', 'raj.soni', 'ecs2.cnc@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9979267224', '2022-03-01', 1, 1, 24, 'PPC', NULL, '1071'),
('JAYPALSINH RAJENDRASINH DIVERA', 'jaypalsinh.divera', 'jaypalsinh.divera@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9424840110', '2022-04-01', 1, 1, 25, 'CNC Setter', NULL, '1075'),
('SHAILESHBHAI FULSINGBHAI RATHVA', 'shaileshbhai.rathva', 'ecs2.store2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '8866708087', '2022-06-01', 1, 1, 26, 'Store Executive', NULL, '1102'),
('UTKALKUMAR BHARATBHAI PATEL', 'utkalkumar.patel', 'utkalkumar.patel@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9998555236', '2022-07-01', 1, 1, 25, 'CNC Setter', NULL, '1113'),
('VIJAYKUMAR SHANKARRAO SHINDE', 'vijaykumar.shinde', 'ecs2.prod2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9824859274', '2023-03-01', 1, 1, 25, 'Production Head', NULL, '1168'),
('AMAN VIJAYBHAI MAKWANA', 'aman.makwana', 'ecs2.qc1@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9725140319', '2024-04-01', 1, 1, 23, 'Quality Engineer', NULL, '1281'),
('SHAHEJAD FIROJBHAI SHAIKH', 'shahejad.shaikh', 'ecs2.design@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '8160015674', '2024-04-01', 1, 1, 27, 'Design Engineer', NULL, '1282'),
('PRAVINBHAI CHARANBHAI BARIYA', 'pravinbhai.bariya', 'pravinbhai.bariya@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9913039056', '2025-09-01', 1, 1, 25, 'CNC Setter', NULL, '1485'),
('JAYDEEPBHAI BABUBHAI PARMAR', 'jaydeepbhai.parmar', 'jaydeepbhai.parmar@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '8733801421', '2025-09-01', 1, 1, 25, 'CNC Setter', NULL, '1486'),
('VIPULBHAI HARESHKUMAR ROHIT', 'vipulbhai.rohit', 'ecs2.qc2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9727350144', '2026-01-01', 1, 1, 23, 'Quality Engineer', NULL, '1518'),
('PREET MANUBHAI PARMAR', 'preet.parmar', 'preet.parmar@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9313668871', '2026-03-01', 1, 1, 23, 'Trainee Engineer', NULL, '1544'),
('PARTH VIJATBHAI CHALKE', 'parth.chalke', 'parth.chalke@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '7984734178', '2026-03-18', 1, 1, 23, 'Trainee Engineer', NULL, '1546'),
('CHIRAGKUMAR NAGINBHAI PARMAR', 'chiragkumar.parmar', 'ecs2.qc1@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9558420222', '2026-03-02', 1, 1, 28, 'JR. Quality Engineer', NULL, '1569'),
('RUCHIBEN MOHANBHAI PACHANI', 'ruchiben.pachani', 'ecs2.hr@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '6351280856', '2026-05-01', 1, 1, 21, 'Hr Executive', NULL, '1586'),
('OM SANDEEP GAEKWAD', 'om.gaekwad', 'om.gaekwad@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '8487940689', '2026-06-15', 1, 1, 23, 'JR. Quality Engineer', NULL, '1608'),
('SAURAV GHANSHYAMBHAI PATEL', 'saurav.patel', 'ecs2.qc1@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '6355959726', '2026-07-20', 1, 1, 23, 'Quality Engineer', NULL, '1644'),
('SAURABH PRAVINKUMAR SHAH', 'saurabh.shah', 'ecs2.store2@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9023129326', '2026-09-04', 1, 1, 26, 'Store Executive', NULL, '1673'),
('DHRUV HASHMUKHBHAI PRAJAPATI', 'dhruv.prajapati', 'dhruv.prajapati@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '8511474304', '2026-09-21', 1, 1, 29, 'Maintenance Engineer', NULL, '1675'),
('TANVEER FIROJBHAI MANSURI', 'tanveer.mansuri', 'ecs2.purchase@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9328329384', '2026-10-05', 1, 1, 30, 'Purchase Executive', NULL, '1683'),
('PRATEEK YOGESHBHAI ANDANI', 'prateek.andani', 'ecs2.development@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9106352769', '2026-10-07', 1, 1, 31, 'Development Engineer', NULL, '1684'),
('UTTAMSINH RANVEERSINH PARMAR', 'uttamsinh.parmar', 'ecs2.prod3@epoxyhouse.com', '$2b$10$OO8BhcmVmTUmzPVf0pbxkeP0M9o1elXgWoHa/RvafSvhqobuZ9UV2', 'user', 6, 10, 2, '9712692366', '2026-10-15', 1, 1, 25, 'Production Engineer', NULL, '1685');

-- Populate junction table: user_companies
INSERT IGNORE INTO user_companies (user_id, company_id)
SELECT id, company_id
FROM users
WHERE organization_id = 6
  AND username IN ('daxesh.shah', 'prashnat.amin', 'panjabi.dilipsinh', 'jigarkumar.shah', 'vasant.patel', 'nileshkumar.patel', 'dharmesh.patel', 'vilas.bhide', 'mehul.painter', 'vaibhav.shah', 'dhruv.soneji', 'madhur.dalal', 'mitesh.patel', 'jyotika.patil', 'jayesh.amin', 'suresh.patel', 'pathik.vishana', 'vinodkumar.thorve', 'parth.darji', 'priyansh.chauhan', 'mita.pal', 'kaushal.mehta', 'avanish.shah', 'foram.prajapati', 'pratham.hande', 'zeel.shah', 'reshma.mody', 'dharmendra.valmiki', 'piyush.bansal', 'shyam.gohel', 'chaitanya.joshi', 'mukesh.brahmbhatt', 'chirag.sheth', 'ajaykumar.panchal', 'chetan.sable', 'harsh.sharma', 'neel.padhiyar', 'tirth.shah', 'madhavi.lakhani', 'avinash.parmar', 'pavan.prajapati', 'gayatri.patel', 'sonukumar.shah', 'raj.soni', 'jaypalsinh.divera', 'shaileshbhai.rathva', 'utkalkumar.patel', 'vijaykumar.shinde', 'aman.makwana', 'shahejad.shaikh', 'pravinbhai.bariya', 'jaydeepbhai.parmar', 'vipulbhai.rohit', 'preet.parmar', 'parth.chalke', 'chiragkumar.parmar', 'ruchiben.pachani', 'om.gaekwad', 'saurav.patel', 'saurabh.shah', 'dhruv.prajapati', 'tanveer.mansuri', 'prateek.andani', 'uttamsinh.parmar');

-- Populate junction table: user_departments
INSERT IGNORE INTO user_departments (user_id, department_id, department_role)
SELECT id, department_id, 'USER'
FROM users
WHERE organization_id = 6
  AND username IN ('daxesh.shah', 'prashnat.amin', 'panjabi.dilipsinh', 'jigarkumar.shah', 'vasant.patel', 'nileshkumar.patel', 'dharmesh.patel', 'vilas.bhide', 'mehul.painter', 'vaibhav.shah', 'dhruv.soneji', 'madhur.dalal', 'mitesh.patel', 'jyotika.patil', 'jayesh.amin', 'suresh.patel', 'pathik.vishana', 'vinodkumar.thorve', 'parth.darji', 'priyansh.chauhan', 'mita.pal', 'kaushal.mehta', 'avanish.shah', 'foram.prajapati', 'pratham.hande', 'zeel.shah', 'reshma.mody', 'dharmendra.valmiki', 'piyush.bansal', 'shyam.gohel', 'chaitanya.joshi', 'mukesh.brahmbhatt', 'chirag.sheth', 'ajaykumar.panchal', 'chetan.sable', 'harsh.sharma', 'neel.padhiyar', 'tirth.shah', 'madhavi.lakhani', 'avinash.parmar', 'pavan.prajapati', 'gayatri.patel', 'sonukumar.shah', 'raj.soni', 'jaypalsinh.divera', 'shaileshbhai.rathva', 'utkalkumar.patel', 'vijaykumar.shinde', 'aman.makwana', 'shahejad.shaikh', 'pravinbhai.bariya', 'jaydeepbhai.parmar', 'vipulbhai.rohit', 'preet.parmar', 'parth.chalke', 'chiragkumar.parmar', 'ruchiben.pachani', 'om.gaekwad', 'saurav.patel', 'saurabh.shah', 'dhruv.prajapati', 'tanveer.mansuri', 'prateek.andani', 'uttamsinh.parmar');

COMMIT;
