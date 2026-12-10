# The Mongol Empire: Expert — claim ledger

This ledger quotes the passage behind every claim in `lesson.yml`. Wikipedia quotes come from the plain text of the revisions pinned in `lesson.yml`, fetched on 10 December 2026. Review the story against this ledger before setting `reviewed: true`. The derive step packs only `lesson.json`, so this file stays out of the dataset.

## Scholarly works

Works are cited directly (`work` in `lesson.yml`). Each was checked against Crossref (DOI) or Open Library (work id) on 10 December 2026, including the authors' names. Where Crossref gives an abstract, or the work is open access, it is quoted below. Elsewhere the work is cited for the position that the pinned Wikipedia revision attributes to it, and the attributing passage is quoted. Those works have not been read in full. Read them before setting `reviewed: true`.

- *cleaves-1955*: Cleaves, "The Historicity of the Baljuna Covenant", *HJAS* (1955), doi:10.2307/2718438. Attributed by *baljuna*: "In 1955, Francis Woodman Cleaves published an essay repudiating this assumption; Cleaves's theory has now become general among historians".
- *fennell-1983*: Fennell, *The Crisis of Medieval Russia 1200–1304*, doi:10.4324/9781315837192 (Routledge reissue). Attributed by *kalka*: "John Fennell … calls many of these figures into doubt, saying the numbers given in the Russian sources … are formulaic or exaggerated".
- *jackson-2005*: Jackson, *The Mongols and the West, 1221–1410*, Open Library OL13638627W. It is listed among the sources of the pinned *mohi* revision. It is cited for context only and carries no specific claim.
- *buntgen-2016*: Büntgen & Di Cosmo, *Scientific Reports* (2016), doi:10.1038/srep25606. Abstract: "Documentary sources and tree-ring chronologies reveal warm and dry summers from 1238–1241, followed by cold and wet conditions in early-1242. Marshy terrain across the Hungarian plain most likely reduced pastureland and decreased mobility, as well as the military effectiveness of the Mongol cavalry, while despoliation and depopulation ostensibly contributed to widespread famine." A critique, "Climate of doubt" (*Sci. Rep.* 2017), drew a reply from the authors, doi:10.1038/s41598-017-12126-8. The critique's own record was not confirmed, so it is not cited.
- *pow-2019*: Pow, in *Socio-Environmental Dynamics along the Historical Silk Road* (Springer 2019), doi:10.1007/978-3-030-00728-7_15. Abstract: "This paper employs a comparative historical methodology to discuss three broad topics: the suitability of the Kingdom of Hungary for long-term occupation by the Mongols; the role that the climatic events of 1242 played in the famine …". The timing argument is attributed to Pow by *europe*: "As Stephen Pow pointed out … a messenger would have to be able to make the journey from Mongolia to Central Europe in a little over three months". That passage may draw on his other work. Check it in the chapter.
- *allsen-1987*: Allsen, *Mongol Imperialism* (UC Press), Open Library OL3346277W. It is cited in the pinned *mongke* revision. The lesson says only that it studies Möngke's centralization, which matches its subtitle in the catalogue ("The Policies of the Grand Qan Möngke in China, Russia, and the Islamic Lands"). Confirm the subtitle in the book.
- *biran-1997*: Biran, *Qaidu and the Rise of the Independent Mongol State in Central Asia* (Curzon), Open Library OL2191316W. It is cited in the pinned *kaidu* revision. The lesson's claim is its title.
- *rossabi-1988*: Rossabi, *Khubilai Khan: His Life and Times* (UC Press), Open Library OL4123810W. Attributed by *japan*: "Morris Rossabi writes that Conlan is correct … He puts forward the alternative figure of 70,000 soldiers and sailors". It is also cited in *xiangyang*. Rossabi's 70,000 may come from a later work. Check the page.
- *conlan-2001*: Conlan, *In Little Need of Divine Intervention* (Cornell East Asia Program), Open Library OL8903168W. Attributed by *japan*: "Thomas Conlan … writes that they were likely exaggerated by an order of magnitude (140,000), implying that it was 14,000 soldiers and sailors instead". On the scroll: "Conlan has shown that the illustration of the projectiles was added to the scrolls in the 18th century".
- *coedes-1968*: Cœdès, *The Indianized States of Southeast Asia* (University of Hawaii Press), Open Library OL21223298W. It is cited in the pinned *java* revision, for context only.
- *wheelis-2002*: Wheelis, *Emerging Infectious Diseases* 8(9) (2002), doi:10.3201/eid0809.010536. The article is open access. It reads: "I conclude that the claim that biological warfare was used at Caffa is plausible and provides the best explanation of the entry of plague into the city", and "The siege of Caffa, for all of its dramatic appeal, probably had no more than anecdotal importance in the spread of plague".
- *barker-2021*: Barker, *Speculum* 96(1) (2021), doi:10.1086/711596. Attributed by *caffa*: "overreliance on Mussi's treatise has misled scholars about the geography, chronology and human intentions behind early plague transmission"; "The disease most likely moved into the city from the harborside".
- *spyrou-2022*: Spyrou et al., *Nature* (2022), doi:10.1038/s41586-022-04800-3. Abstract: "cemeteries located near Lake Issyk-Kul of modern-day Kyrgyzstan … tombstone inscriptions directly dated to 1338–1339 state 'pestilence' as the cause of death". *black-death*: "teeth of seven individuals … Kara-Djigach and Burana".

## Shapes and sites

The realm polygons are those of the `mongol-empire` story (`tier: uncertain`), and they are not claims. Sites taken from the articles' own coordinates: Zhongxing (Yinchuan article), Yehuling, Otrar, Kalka (the article's marker; the site is unidentified, so its tier is uncertain), Karakorum, Mohi, Alamut, Xiangyang, Bạch Đằng, Rab'-e Rashidi, Caffa and Kulikovo. The following are estimates from the articles' descriptions, all with `tier: uncertain` and wide radii: Baljuna ("most likely … on the Kalka River" in SE Mongolia), Köde'e Aral, Diaoyu (Hechuan), the Terek battle, Takashima, and the Yellow River works. Talas is `contested`, because its date and place are disputed, so it is never practised. Route anchors are rough sketches of the itineraries described.

## 1203 · Baljuna

- *baljuna*: "an oath sworn in mid-1203 AD by Temüjin … and a small group of companions, subsequently known as the Baljunatu"; "Baljuna, an unidentified river or lake in south-eastern Mongolia".
- "In late 1203, a revitalised Temüjin … defeated the Kereit in a hard-fought three-day battle at the Jeje'er Heights on the lower Kherlen River."
- "There were no Mongols, apart from Temüjin and his brother Qasar, in the traditional nineteen"; "either 2,600 or 4,600 warriors".
- Debate: "sinologists [doubted] the episode's historicity for nearly a century, from Palladius in the 1860s to … Paul Pelliot, Arthur Waley, and René Grousset"; "The incident … is omitted completely from the Secret History." For Cleaves, see above.

## 1209 · The flood at Zhongxing

- *western-xia*: "a siege of the Western Xia capital Yinchuan that lasted nearly a year, during which the Mongols tried to divert a river to flood the city, but accidentally flooded their own camp instead"; "the dike used to divert the river broke, and the ensuing flood wiped out the Mongol camp".
- "Emperor Xiangzong of Western Xia surrendered to the Mongols in January 1210"; "It is to our advantage when our enemies attack each other. Wherein lies the danger to us?"

## 1211 · Yehuling

- *yehuling*: "Genghis Khan sent his general Muqali … a surprise cavalry charge … at Huan'erzui (獾兒嘴; lit. "Badger Mouth")"; "the Mongols were unable to deploy their superior cavalry … hence they dismounted and fought on foot".
- "not to conquer territory, but as a chevauchée to plunder, gather information".
- "Paul Ratchnevsky estimated the Mongol army in 1211 at 65,000 soldiers with 10,000 allies, while the Jin had 500,000 infantry and 120,000 cavalry"; elsewhere the Jin commander "had only 30,000–50,000 troops".

## 1218 · Otrar

- *otrar*: "a Mongol trading caravan of 450 merchants in winter 1218-19 … Inalchuq accused them of espionage and had them killed"; "one of Terken Khatun's nephews".
- "It is likely that the charge of espionage was somewhat accurate"; "Inalchuq was captured alive, and was executed."
- Debate: "While some chroniclers, such as al-Nasawi attribute blame solely to Inalchuq's greed, most others state that Muhammad either allowed or explicitly ordered the massacre. Paul Ratchnevsky notes that Inalchuq must have at least had 'tacit agreement'".
- Note: the stop says "the shah's mother". Terken Khatun was the mother of Shah Muhammad, according to the *otrar* article's context. Check the wording.

## 1223 · Kalka

- *kalka*: "armies were led by Jebe and Subutai … the Cumans under Köten"; "The Rus' pursued the Mongols, who were in a feigned retreat, for several days"; Mstislav of Kiev surrendered "in return for a promise of safe conduct … Once they surrendered, however, the Mongols slaughtered them"; "the Mongols were not there to conquer".
- "Leo de Hartog gives the size of the Rus' army as 30,000, while Richard Gabriel and Hector Hugh Munro claim … 80,000". For Fennell, see above.

## 1235 · Karakorum walls and the yam

- *karakorum*: "Until 1235, Karakorum seems to have been little more than a yurt town; only then, after the defeat of the Jin empire, did … Ögedei erect city walls and build a fixed palace."
- *yam*: "extensively used and expanded by Ögedei Khan"; "relay stations … usually around 20–40 miles (32–64 km) apart"; messengers "covered 200–300 kilometres"; "the existing Jin posts were incorporated into the yam system".
- Debate: "According to The Secret History of the Mongols, the yam was founded by Ögedei Khan. Other sources show that a rudimentary postal system had already existed during the reign of Genghis Khan."

## 1241 · Mohi

- *mohi*: "The Battle of Mohi (11 April 1241) … southwest of the Sajó River"; "Batu suffered heavy losses, losing thirty of his baatars … and one of his lieutenants, Bakatu"; "the Hungarians lost 10,000 men, suggesting their whole army was around that size"; "Rashid al-Din … report that the Mongol force for the entire Central European invasion was 40,000 horsemen".
- Two days after Legnica: *europe* (Legnica on 9 April 1241), as in the `mongol-empire` story.
- The 10,000 comes from the *Epternacher Notiz*, an annal from Echternach.

## 1242 · The withdrawal

- *europe*: "They eventually reached the Austrian borders and the Adriatic shores in Dalmatia"; "the Mongols under the leadership of Kadan (Qadan) attacked Klis Fortress in Croatia in March 1242"; "In late March 1242, they began to withdraw."
- Ögedei: "The most common reason given for this withdrawal is the Great Khan Ögedei's death on December 11, 1241"; it "is attested to by one primary source: the chronicle of Giovanni da Pian del Carpine".
- Rashid al-Din "explicitly states … that the Mongols were not even aware of Ögedei's death when they began their withdrawal". For Pow and for Büntgen & Di Cosmo, see above.
- The route "through the Balkans" is a rough sketch. *europe* mentions a return through Serbia and Bulgaria, and calls Rashid al-Din's report of a sack of Tarnovo "unlikely".

## 1246 · Carpine and Güyük

- *guyuk*: "Güyük's enthronement on 24 August 1246, near the Mongol capital at Karakorum, was attended by a large number of foreign ambassadors: the Franciscan friar and envoy of Pope Innocent IV, Giovanni da Pian del Carpine … Grand Prince Yaroslav II of Vladimir".
- *carpine*: "Carpini embarked from Lyon … on Easter day (16 April 1245)"; Güyük "refused the invitation to become Christian and demanded rather that the Pope and rulers of Europe should come to him and swear allegiance to him". The route by way of Batu's camp on the Volga comes from the same article.

## 1251 · The Toluid coup

- *mongke*: "Despite vehement objections from Bala, Oghul Qaimish's scribe, the kurultai approved Möngke"; "Oghul's son Khoja and Ögedei's favorite grandson Shiremun came to "pay homage" … but they brought the entire army of the Ögedei faction with them"; "Oghul Qaimish was sewn up into a sack and tossed into a river and drowned"; deaths "range from 77 to 300".

## 1256 · Alamut

- *alamut*: "The Siege of Alamut took place in December 1256"; "Following the capitulation of the Nizari Imam, Rukn al-Din Khurshah during the siege of Maymun-Diz"; "on 19 November, Khurshah and his entourage descended from the fortress and surrendered"; "the Mongols subsequently dismantled the fortifications and destroyed its famous library"; "According to Juvayni, he became responsible to take care of Alamut's famous library."

## 1259 · Diaoyu

- *diaoyu*: "Möngke's siege of Diaoyu Castle began sometime between 24 February and 25 March 1259"; "After receiving the news that his brother died, Kublai decided to withdraw his troops."
- Debate: "Chinese sources claim that Möngke was mortally injured by artillery fire … or a bolt from a crossbow arrow (this claim is corroborated by the writings of the Syriac monk Bar Hebraeus), while Persian sources suggest that Möngke died from infectious diseases like dysentery or cholera".
- *mongke*: reign "to 11 August 1259".

## 1263 · The Terek

- *berke-hulegu*: "On January 13, 1263, a fierce battle raged on the banks of the Terek River from dawn until nightfall"; "While crossing the frozen river, the ice cracked under their weight, and many soldiers drowned"; Berke said "Mongols are killed by Mongol swords."
- The Ilkhanate's early victories (Shabaran, 15 Nov) and its capture of Derbent (7 Dec) come from the same article's narrative.
- The lesson calls it "the first open war between Mongol khanates". Check this framing in the article before review.

## 1269 · Talas

- *kaidu*: "In 1268, Kaidu had been defeated by the forces of the great khan Kublai in the area of Almaliq"; "invested as ruler of the previously dispersed Ulus of Ögedei at a kurultai at Talas in August/September 1271".
- Debate: "Rashid al-Din claims that the meeting took place in the spring of 1269 in Talas (then called Yangi), while Wassaf writes that it took place around 1267 to the south of Samarkand."

## 1273 · Xiangyang

- *xiangyang*: "a protracted series of battles … from 1267 to 1273"; "the siege of the twin fortified cities of Fancheng and Xiangyang"; "the Han River was a major tributary into the Yangtze river"; "Experts Ismail and Al al-Din were sent by Abaqa, Ilkhan of Persia, to China by the decree of Kublai Khan in 1272"; "Lü Wenhuan … surrendered … in 1273".
- *trebuchet*: "the counterweight trebuchet was called the húihúi pào (回回砲, Muslim trebuchet)". It also says "The earliest definite mention of the counterweight trebuchet in China was in 1268", which conflicts with the 1272 arrival, so the stop avoids that date.

## 1281 · Japan

- *japan*: "a two-meter (6.6 ft) high wall was constructed in 1276"; "Some Mongol ships came ashore but were unable to make it past the defensive wall"; "On 15 August, a great typhoon, known in Japanese as kamikaze, struck the fleet at anchor".
- "Meteorologist Arakawa Hidetoshi was the first to counter the popular view, attributing to the destruction of the ships to multiple factors: bad ship quality, loss during battle, along with bad weather."
- "In 1994 … Four wooden anchors where [sic] found"; "in 2000 a multiyear excavation … Large portions of a hull were found, along with over 2000 different artifacts."
- The traditional 140,000, Conlan's figure and Rossabi's figure: see the works above.

## 1288 · Bạch Đằng

- *bach-dang*: "He studied the tidal lore, and ordered beds of stakes to be planted under the water"; "He used the same tactic that Ngô Quyền had against the Chinese in 938"; "Then the tide receded … revealing wooden stakes"; "the Vietnamese captured 400 Yuan warships"; "Omar was captured by the Vietnamese"; Hưng Đạo "contrived to have the ship transporting Omar back to sink at sea".
- Omar was a Khwarezmian Muslim, the son of Nasr al-Din, according to the same article.

## 1293 · Java

- *java*: "attempted in 1293 to invade Java … with 20,000 to 30,000 soldiers"; "Kediri surrendered, but the Yuan forces were betrayed by their erstwhile ally, Majapahit, under Raden Wijaya"; "the invasion ended with Yuan failure and strategic victory for the new state, Majapahit"; "the Han Chinese Shi Bi, the Yugur Yighmish … and the Han Chinese Gao Xing"; Majapahit "was taken from maja fruit that had a bitter taste".
- The stop says Java was to be punished. Check the article's account of the envoy Meng Qi before review.

## 1295 · Ghazan

- *ghazan*: "Ghazan converted to Sunni Islam, on June 16, 1295, … as a condition for Nawruz's military support"; "was educated by a Chinese Buddhist monk".
- Not used: a passage in this revision that claims he later left Islam.

## 1313 · Özbeg

- *ozbeg*: "Khan of the Golden Horde from 1313 to 1341"; Russian chronicles say he "became a Muslim"; "Öz Beg may have converted in order to secure support from the Muslim begs"; "many Mongol nobles were against him due to fears that they would be forced to adopt Islamic law."

## 1318 · Rashid al-Din

- *rashid*: "born in 1247 into a Persian Jewish family"; "The Compendium was completed between 1307 and 1316, during the reign of Öljaitü"; "In 1318, Rashid al-Din was charged with having poisoned Öljaitü and was executed on July 13"; "His Jewish ancestry was referenced numerous times in the court."
- *rab-e-rashidi*: the site in Tabriz, with the article's coordinates. *rashid* also says "Rab'-e Rashidi at Qazvin". The Rab'-e Rashidi article and its coordinates put it at Tabriz, so Qazvin serves as a distractor.

## 1335 · Abu Sa'id

- *abu-said*: he "died on his way in Karabakh on the night of 30 November 1335" while facing "another invasion by Özbeg"; "After his death in 1335, the Ilkhanate disintegrated." The core line leaves out the absence of an heir, which this revision does not state.

## 1346 · Caffa

- *caffa*: "Janibeg renewed the siege in 1345 but was again forced to lift it after a year, this time by an epidemic of plague that devastated his force"; the corpse story "stems from a single account by Gabriel de Mussis"; "de Mussis was not present at the siege".
- *black-death*: "the earliest victims … at two cemeteries in the Chüy Valley near Lake Issyk-Kul"; "According to John Norris, evidence from Issyk-Kul indicates a small sporadic outbreak". For Wheelis, Barker and Spyrou, see above.
- "Reaches Europe within two years" is a paraphrase of the pandemic dates (1346–1353) given in the *black-death* article and the Spyrou abstract. Check it before review.

## 1351 · Red Turbans

- *red-turbans*: "a mass mobilization of workers … numbering 150,000 … to rechannel the Yellow River … saw ripe conditions for recruitment by the Red Turbans"; "Han Shantong, and his advisor, Liu Futong, successfully recruited from the disgruntled workers".
- *toqtoa*: "employing 150,000 civilian workers, 20,000 soldiers"; Gaoyou: "on the brink of succeeding when he was abruptly dismissed". The same article says "200,000 men" elsewhere.

## 1368 · Toghon Temür

- *toghon-temur*: the Ming "captured Khanbaliq in 1368, Toghon Temür retreated to the Mongolian steppe"; he "died at Yingchang in 1370".
- *northern-yuan*: the name "Great Yuan" was "abandoned by the Jorightu Khan Yesüder in 1388".

## 1380 · Kulikovo and Karakorum

- *kulikovo*: "8 September 1380"; Mamai "was not a Genghisid"; the chronicle figure of "150–200,000" "is completely unreliable"; "Archaeologist Dvurechensky … determined the number of the Russian army as 6,000–7,000 warriors". Dmitry Donskoy is named in the article.
- *northern-yuan*: "In 1380, the Ming invaded Northern Yuan and sacked Karakorum, although they were eventually forced to withdraw."
