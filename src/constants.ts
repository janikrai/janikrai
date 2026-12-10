import { Project } from './types';

export const SELECTED_PROJECT_ORDER: string[] = [
  'this-is-home',
  'into-the-heat',
  'unbound',
  'nurses-see-it-all',
  'farm-to-table',
  'for-her',
  'bliss',
  'with-love',
];

export const ARCHIVE_PROJECT_ORDER: string[] = [
  'this-is-home',
  'into-the-heat',
  'unbound',
  'nurses-see-it-all',
  'farm-to-table',
  'for-her',
  'bliss',
  'with-love',
  'stillness',
  'light-between-us',
  'still-close',
  'push',
  'eternity',
  'life-at-sea',
];

export const ARCHIVE_YEARS: string[] = ['2026', '2024', '2023', '2022', '2021', '2020'];

export const PROJECTS: Project[] = [
  {
    id: 'this-is-home',
    name: 'This Is Home',
    client: 'Vancouver Bandits',
    year: '2024',
    tags: ['Selected', 'Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/this_is_home_-_vancouver_bandits_v1%20(2160p).mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Teasers/Bandits_Teaser.mp4',
    ratio: 'contain',
    credits: `EPs: Milan Mann, Janik Rai
Producer: Kenny Macintyre
Director: Janik Rai
PM: Manuel Thompson
DP: Chris Ajtony
1st AC: Raghava Payment
2nd AC: Aron Zhang
Gaffer: Theo Christianson
Key Grip: Juan Ortiz
Swings: Karthik Sharmap, Vera Arthur, Sammy Vu, Jugraj Singh Mann
Post House: Birthday Editorial
Editor: Steven Tsinokas
Post Producer: Renzo Sunga
Colour House: Artjail
Colourist: Clinton Homuth
Colourist Assist: Austin Tang
Music Composition & Mix: Adrian Bellaire
VFX: Miguel Fernandes`,
    stills: [
      'https://janikrai.b-cdn.net/Stills/Bandits/Bandits10.jpeg',
      'https://janikrai.b-cdn.net/Stills/Bandits/Bandits12.jpeg',
      'https://janikrai.b-cdn.net/Stills/Bandits/Bandits2.jpeg',
      'https://janikrai.b-cdn.net/Stills/Bandits/Bandits3.jpeg',
      'https://janikrai.b-cdn.net/Stills/Bandits/Bandits4.jpeg',
      'https://janikrai.b-cdn.net/Stills/Bandits/Bandits7.jpeg',
      'https://janikrai.b-cdn.net/Stills/Bandits/Bandits8.jpeg',
      'https://janikrai.b-cdn.net/Stills/Bandits/Bandits9.jpeg'
    ]
  },
  {
    id: 'into-the-heat',
    name: 'Into the Heat',
    client: 'Delta Firefighters',
    year: '2024',
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/into_the_heat.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Teasers/into-the-heat.mp4',
    tags: ['Selected', 'Archive'],
    ratio: 'contain',
    stills: [
      'https://janikrai.b-cdn.net/Stills/Into-the-heat/Into-the-heat1.jpeg',
      'https://janikrai.b-cdn.net/Stills/Into-the-heat/Into-the-heat2.jpeg',
      'https://janikrai.b-cdn.net/Stills/Into-the-heat/Into-the-heat3.jpeg',
      'https://janikrai.b-cdn.net/Stills/Into-the-heat/Into-the-heat4.jpeg',
      'https://janikrai.b-cdn.net/Stills/Into-the-heat/Into-the-heat5.jpeg',
      'https://janikrai.b-cdn.net/Stills/Into-the-heat/Into-the-heat6.jpeg',
      'https://janikrai.b-cdn.net/Stills/Into-the-heat/Into-the-heat7.jpeg',
      'https://janikrai.b-cdn.net/Stills/Into-the-heat/Into-the-heat8.jpeg',
    ],
    credits: `Production Company: Workshop Film Co
Director: Janik Rai
Producers: Anthony Packer, Kevin Parker, Janik Rai
DP: Chris Ajtony
Drone: Nick McDonough
1st AC: Adrian Kurbegovic
Gaffer: Kenneth Martinez
Key Grip: Juan Ortiz
Swing: Jag Mann
Swing: Melusine Yerna
BTS: Jens Mowatt, Jordan Suidy, Noah Pope
Post House: Birthday Editorial
Editor: Steven Tsinokas
EP: Renzo Sunga
Sound: Adrian Bellaire
Colourist: Clinton Homouth
Colour House: Artjail
VFX: Zee Khan`,
  },
  {
    id: 'unbound',
    name: 'Unbound',
    client: 'Salomon',
    year: '2026',
    tags: ['Selected', 'Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/Salomon_Unbound_30_16x9_Social.mp4.mov',
    teaserUrl: 'https://janikrai.b-cdn.net/Final%20Films/Salomon_Unbound_30_16x9_Social.mp4.mov',
    teaserPosterUrl: 'https://janikrai.b-cdn.net/Stills/Salomon%20-%20Unbound.jpg',
    ratio: 'contain',
    credits: `Director: Janik Rai
DP: Chris Ajtony
PM: Manuel Thompson
Editor: Steven Tsinokas
Sound: Adrian Bellaire
Colourist: Clinton Homuth
VFX: Miguel Fernandes`,
  },
  {
    id: 'nurses-see-it-all',
    name: 'Nurses See It All',
    client: 'BCNU',
    tags: ['Selected', 'Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/BCNU-NursesSeeItAll-60_3x2_ProRes_WEB-MIX-2.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Final%20Films/BCNU-NursesSeeItAll-60_3x2_ProRes_WEB-MIX-2.mp4',
    teaserPosterUrl: 'https://janikrai.b-cdn.net/Stills/BCNU_Still.jpg',
    ratio: 'contain',
  },
  {
    id: 'farm-to-table',
    name: 'Farm to Table',
    client: 'JBS Foods',
    year: '2023',
    tags: ['Selected', 'Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/farm-to-table.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Teasers/farm-to-table.mp4',
    ratio: 'contain',
    laurelUrls: [
      'https://janikrai.b-cdn.net/Laurels/IMG_0451.png'
    ],
    credits: 'Producers: Janik Rai, Sagar Deol, Albert Banahene\nDirector: Janik Rai\nDP: Chris Ajtony\n1st AC: Adrian Kube\nGaffer: Peter Phamm\nSwing: Mac Boyle, Tanner Smith\nDrone Op: Nick McDonough\nEditor: Melissa Lam\nSound: Callum Wilson & Glyn Allen\nMusic: Jonathan K\nColourist: Clinton Homuth\nColour Producer: Alison Kinnear\nColourist Assist: Austin Tang',
    stills: [
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_1.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_2.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_3.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_4.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_5.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_6.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_7.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_8.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_9.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_10.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_11.jpg',
      'https://janikrai.b-cdn.net/Stills/farm-to-table/farm-to-table_12.jpg'
    ]
  },
  {
    id: 'for-her',
    name: 'For Her',
    client: 'Love Life ALS',
    year: '2023',
    tags: ['Selected', 'Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/for-her.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Final%20Films/for-her.mp4',
    ratio: 'contain',
    credits: 'EP: Glenn Love\nDirector: Janik Rai\nDP: Chris Ajtony\n1st AC: Ronald Lee\nGaffer: Luke Hubner\nSwing: Peter Yu\nProduction Design: Alyssa Thomas\nEditor: Davane\nSound: Jonathan K\nColourist: So Young Park\nCasting Director: Snejina Stoilova\nCasting Agency: Alaeria Artists',
    stills: [
      'https://janikrai.b-cdn.net/Stills/for-her/for-her1.jpeg',
      'https://janikrai.b-cdn.net/Stills/for-her/for-her2.jpeg',
      'https://janikrai.b-cdn.net/Stills/for-her/for-her3.jpeg',
      'https://janikrai.b-cdn.net/Stills/for-her/for-her4.jpeg',
      'https://janikrai.b-cdn.net/Stills/for-her/for-her5.jpeg',
      'https://janikrai.b-cdn.net/Stills/for-her/for-her6.jpeg',
      'https://janikrai.b-cdn.net/Stills/for-her/for-her7.jpeg',
      'https://janikrai.b-cdn.net/Stills/for-her/for-her8.jpeg'
    ]
  },
  {
    id: 'bliss',
    name: 'Bliss',
    client: 'Narrative',
    year: '2023',
    tags: ['Selected', 'Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/bliss.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Teasers/bliss.mp4',
    ratio: 'contain',
    credits: 'Director: Janik Rai\nProducer: Sagar Deol\nDP: Nate Magnuson\nEditor: Janik Rai & Jeremy Chen\nColourist: João Homem\nComposer: Glyn Allen\nSound: Jordan Burgess',
    stills: [
      'https://janikrai.b-cdn.net/Stills/bliss/Bliss1.jpg',
      'https://janikrai.b-cdn.net/Stills/bliss/Bliss2.jpg',
      'https://janikrai.b-cdn.net/Stills/bliss/Bliss5.jpg',
      'https://janikrai.b-cdn.net/Stills/bliss/Bliss6.jpg',
      'https://janikrai.b-cdn.net/Stills/bliss/Bliss8.jpg',
      'https://janikrai.b-cdn.net/Stills/bliss/Bliss9.jpg',
      'https://janikrai.b-cdn.net/Stills/bliss/Bliss11.jpg',
      'https://janikrai.b-cdn.net/Stills/bliss/Bliss12.jpg'
    ]
  },
  {
    id: 'with-love',
    name: 'With Love',
    client: 'Barcelos',
    year: '2023',
    tags: ['Selected', 'Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/barcelos.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Teasers/barcelos.mp4',
    ratio: 'contain',
    credits: 'Director: Janik Rai\nProducers: Dhun Sharma & Sagar Deol\nDP: Chris Ajtony\nGaffer: Mike Pintea\nKey Grip: Dayton Lewis\n1st AC: Miguel M\nEditor: Hayley Sawatzky\nMusic: Glyn Allen\nColourist: João Homem\nCamera: Keslow Camera',
    stills: [
      'https://janikrai.b-cdn.net/Stills/Barcelos/barcelos_1.jpg',
      'https://janikrai.b-cdn.net/Stills/Barcelos/barcelos_2.jpg',
      'https://janikrai.b-cdn.net/Stills/Barcelos/barcelos_3.jpg',
      'https://janikrai.b-cdn.net/Stills/Barcelos/barcelos_4.jpg',
      'https://janikrai.b-cdn.net/Stills/Barcelos/barcelos_5.jpg',
      'https://janikrai.b-cdn.net/Stills/Barcelos/barcelos_6.jpg',
      'https://janikrai.b-cdn.net/Stills/Barcelos/barcelos_7.jpg',
      'https://janikrai.b-cdn.net/Stills/Barcelos/barcelos_8.jpg'
    ]
  },
  {
    id: 'stillness',
    name: 'Stillness',
    client: 'Narrative',
    year: '2022',
    tags: ['Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/stillness_v1%20(1440p).mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Final%20Films/stillness_v1%20(1440p).mp4',
    ratio: 'cover',
    credits: 'Director: Janik Rai\nDP: Chris Ajtony\nMacro DP: Nate Magnuson\nEditor: Janik Rai & Davanè\nColourist: João Homem\nComposer & Sound: Yetsho\nVFX: Davanè',
    stills: [
      'https://janikrai.b-cdn.net/Stills/stillness/Meditation1.jpeg',
      'https://janikrai.b-cdn.net/Stills/stillness/Meditation2.jpeg',
      'https://janikrai.b-cdn.net/Stills/stillness/Meditation3.jpeg',
      'https://janikrai.b-cdn.net/Stills/stillness/Meditation4.jpeg'
    ]
  },
  {
    id: 'light-between-us',
    name: 'Light Between Us',
    client: 'Nanak Foods',
    year: '2022',
    tags: ['Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/Nanak%20DC%20Online%20v02%20WEB.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Teasers/light-between-us.mp4',
    ratio: 'contain',
    credits: 'Writer & Director: Janik Rai\nProducers: Marcus Fang & Antony Packer\nDP: Chris Ajtony\nGaffer: Peter Pham\nKey Grip: Alessandro Guerrera\nAC: Alessio Trani\nProduction Designer: Jasleen Notay\nEditorial: Outsider Editorial\nEditor: Daniel Karan\nPost EP: Kayan Choi\nMusic: Landon Trimble\nSound: Kevin Parker & Lucifer Media Labs\nColourist: Joao Homem\nVFX: Navi Joshi\nBTS: Noah Pope\nProduction Company: Workshop Film Company',
    stills: [
      'https://janikrai.b-cdn.net/Stills/light-between-us/Nanak_Diwali1.jpg',
      'https://janikrai.b-cdn.net/Stills/light-between-us/Nanak_Diwali2.jpg',
      'https://janikrai.b-cdn.net/Stills/light-between-us/Nanak_Diwali3.jpg',
      'https://janikrai.b-cdn.net/Stills/light-between-us/Nanak_Diwali4.jpg',
      'https://janikrai.b-cdn.net/Stills/light-between-us/Nanak_Diwali5.jpg',
      'https://janikrai.b-cdn.net/Stills/light-between-us/Nanak_Diwali6.jpg',
      'https://janikrai.b-cdn.net/Stills/light-between-us/Nanak_Diwali7.jpg',
      'https://janikrai.b-cdn.net/Stills/light-between-us/Nanak_Diwali8.jpg'
    ]
  },
  {
    id: 'still-close',
    name: 'Still Close',
    client: 'Nanak Foods',
    year: '2021',
    tags: ['Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/still-close.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Teasers/still-close.mp4',
    ratio: 'contain',
    credits: 'Writer & Director: Janik Rai\nDP: Jan Klompje\nAC: Sagar Deol\nArt Director: Deep Dhillon\nPM: Parm Sidhu\nEdit: Janik Rai & Davané\nSound: Lucifer Media Labs\nColourist: Joao Homem\nBTS: Khush Sandhu',
    stills: [
      'https://janikrai.b-cdn.net/Stills/still-close/still-close_1.jpeg',
      'https://janikrai.b-cdn.net/Stills/still-close/still-close_2.jpeg',
      'https://janikrai.b-cdn.net/Stills/still-close/still-close_3.jpeg',
      'https://janikrai.b-cdn.net/Stills/still-close/still-close_4.jpeg',
      'https://janikrai.b-cdn.net/Stills/still-close/still-close_5.jpeg',
      'https://janikrai.b-cdn.net/Stills/still-close/still-close_6.jpeg',
      'https://janikrai.b-cdn.net/Stills/still-close/still-close_7.jpg',
      'https://janikrai.b-cdn.net/Stills/still-close/still-close_8.jpg'
    ]
  },
  {
    id: 'push',
    name: 'Push',
    client: 'Powerade',
    year: '2021',
    tags: ['Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/push.mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Teasers/push.mp4',
    ratio: 'cover',
    credits: 'Director: Janik Rai\nProducer: Sagar Deol\nDP: Nate Magnuson\nEditor: Jeremy Chen\nColour House: NMV Film Co.\nComposer & Sound: Glyn Allen\nVFX: Michael Gladkey\nB Camera Operator: Mitchell Cook\n1st AC: Dayton Lewis\n1st AC: Alex Chan\nGaffer: Robert Zastre\nLX Swing: Marcos G\nKey Grip: Kyle Wasylowich\nRigging Grip: James Glezos\nSet Designer: Rebekah G\nBTS: Oliver Cao\nCamera Rental: NMV Film Co.',
    stills: [
      'https://janikrai.b-cdn.net/Stills/push/push_1.jpg',
      'https://janikrai.b-cdn.net/Stills/push/push_2.jpg',
      'https://janikrai.b-cdn.net/Stills/push/push_3.jpg',
      'https://janikrai.b-cdn.net/Stills/push/push_4.jpg'
    ]
  },
  {
    id: 'eternity',
    name: 'Eternity',
    client: 'ACC Jewellers',
    year: '2020',
    tags: ['Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/eternity_-_acc_jewellers_v5%20(1080p).mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Final%20Films/eternity_-_acc_jewellers_v5%20(1080p).mp4',
    ratio: 'contain',
    laurelUrls: [
      'https://janikrai.b-cdn.net/Laurels/1.4%20LONGLIST%20LAUREL-GOLD.png',
      'https://janikrai.b-cdn.net/Laurels/IMG_1584-modified.png',
      'https://janikrai.b-cdn.net/Laurels/IMG_0451.png'
    ],
    credits: 'Writer & Director: Janik Rai\nProducer: Sagar Deol\nDP: Jan Klompje\nEditor & Colourist: Jeremy Chen\nComposer & Sound: Alex Krotz\nProduction Designer: Georgia Hartman\nProduction Coordinator: Talia Adora\n1st AD: Patrick Gaudet\n2nd AD: Glenn Love\n3rd AD: Christopher Kormish\n1st AC: Mikael Bidard\n2nd AC: Jordan Fleming\nGaffer: Greg Goudreau\nKey Grip: Andrei Lyksov\nAssistant Head LX: Adriana Hankins\nAssistant Key Grip: Brian Johnson\nCostume Coordinator: Marcela Bucher\nSet Dresser: Maria Garcia\nStylist: Pam Gill\nHair & Makeup: Kiera Castro, Elena J Miller\nHair (Sonam Bajwa): Raj Mand\nMakeup (Sonam Bajwa): Saloni Sagar',
    stills: [
      'https://janikrai.b-cdn.net/Stills/eternity/eternity1.jpg',
      'https://janikrai.b-cdn.net/Stills/eternity/eternity2.jpg',
      'https://janikrai.b-cdn.net/Stills/eternity/eternity4.jpg',
      'https://janikrai.b-cdn.net/Stills/eternity/eternity5.jpg',
      'https://janikrai.b-cdn.net/Stills/eternity/eternity6.jpg',
      'https://janikrai.b-cdn.net/Stills/eternity/eternity7.jpg',
      'https://janikrai.b-cdn.net/Stills/eternity/eternity8.jpg'
    ]
  },
  {
    id: 'life-at-sea',
    name: 'Life at Sea',
    client: 'Fisheries Canada',
    year: '2020',
    tags: ['Archive'],
    videoUrl: 'https://janikrai.b-cdn.net/Final%20Films/life_at_sea_-_fisheries_canada_v4%20(1080p).mp4',
    teaserUrl: 'https://janikrai.b-cdn.net/Final%20Films/life_at_sea_-_fisheries_canada_v4%20(1080p).mp4',
    ratio: 'cover',
    credits: 'Director & DP: Janik Rai\nEditor: Jeremy Chen',
    stills: [
      'https://janikrai.b-cdn.net/Stills/life-at-sea/life-at-sea_1.jpg',
      'https://janikrai.b-cdn.net/Stills/life-at-sea/life-at-sea_2.jpg',
      'https://janikrai.b-cdn.net/Stills/life-at-sea/life-at-sea_3.jpg',
      'https://janikrai.b-cdn.net/Stills/life-at-sea/life-at-sea_4.jpg'
    ]
  }
];

export const CATEGORIES: string[] = ['Selected', 'Archive'];