# 東京地下鉄シミュレーターの地理データ

2026年12月12日のゲームに使用した資料と加工方法です。路線図と3Dの走行経路は別のデータから作りました。

## 路線と距離

| 路線 | 区間 | 停車地点 | 営業キロ | 3D順方向 km | 3D逆方向 km |
| --- | --- | ---: | ---: | ---: | ---: |
| G 銀座線 | 渋谷～浅草 | 19 | 14.2 | 14.18 | 14.19 |
| M 丸ノ内線 | 荻窪～池袋 | 25 | 24.2 | 24.25 | 24.26 |
| Mb 方南町支線 | 方南町～中野坂上 | 4 | 3.2 | 3.22 | 3.22 |
| H 日比谷線 | 中目黒～北千住 | 22 | 20.3 | 20.24 | 20.25 |
| T 東西線 | 中野～西船橋 | 23 | 30.8 | 30.80 | 30.80 |
| C 千代田線 | 代々木上原～北綾瀬 | 20 | 24.0 | 24.12 | 24.12 |
| Y 有楽町線 | 和光市～新木場 | 24 | 28.3 | 28.39 | 28.39 |
| Z 半蔵門線 | 渋谷～押上 | 14 | 16.8 | 16.74 | 16.76 |
| N 南北線 | 目黒～赤羽岩淵 | 19 | 21.3 | 21.37 | 21.36 |
| F 副都心線 | 和光市～渋谷 | 16 | 20.2 | 20.33 | 20.31 |
| A 浅草線 | 西馬込～押上 | 20 | 18.3 | 18.36 | 18.34 |
| I 三田線 | 目黒～西高島平 | 27 | 26.5 | 26.49 | 26.48 |
| S 新宿線 | 新宿～本八幡 | 21 | 23.5 | 23.57 | 23.58 |
| E 大江戸線 | 都庁前～飯田橋～大門～都庁前～光が丘 | 39 | 40.7 | 40.67 | 40.63 |

「順方向」は表の左の駅から右の駅へ進む方向です。大江戸線は外回りを順方向とします。区間別の合計は293停車地点、291種類の駅番号、同じ名前をまとめると216駅名です。中野坂上と都庁前が複数回現れます。これらは鉄道事業者が発表する駅数と集計方法が異なります。

営業キロを運行経路ごとに足した値は312.3 kmです。共用区間を含み、重複のない線路延長とは異なります。和光市～小竹向原は有楽町線と副都心線、目黒～白金高輪は南北線と三田線が共用します。方南町支線と綾瀬～北綾瀬も走れます。直通先の他社線、回送・入出庫、分岐器の切替や進路制御は対象外です。

## 平面位置と縮尺

- 地図の路線と駅中心は[国土交通省・国土数値情報「鉄道データ」2025年度版](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html)を加工しました。データ基準日は2025年12月31日です。[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) に基づき、東京地下鉄および東京都の地下鉄線を抽出し、線分を接続、駅中心を投影して `rail.json` にしました。都営線の駅順と英語名には[東京都交通局・公共交通オープンデータ協議会の路線系統情報](https://ckan.odpt.org/dataset/r_route-toei)も使っています。
- 駅同士の営業キロは路線別の公開資料を照合しました。[東京メトロの営業状況](https://www.tokyometro.jp/corporate/enterprise/passenger_rail/transportation/lines/index.html)、[旅客営業規程の営業キロ程表](https://www.tokyometro.jp/ticket/terms/pdf/ryokyaku_eigyo_260614.pdf#page=43)、[都営地下鉄の概要](https://www.kotsu.metro.tokyo.jp/about/service/subway.html)、[東京都交通局の統計資料](https://www.kotsu.metro.tokyo.jp/about/information/statistics/pdf/statistics_2024_08.pdf#page=11)を参照しています。
- 走行軌道は [OpenStreetMap](https://www.openstreetmap.org/copyright) の旅客列車の経路を方向ごとにつないだものです。使用した関東データは [Geofabrik](https://download.geofabrik.de/asia/japan/kanto.html) の2026年12月10日版、MD5 `c04106acbe9bfc9d28d867fc14fb3390`。方向別の28本の経路を作り、停車点・地上地下・タグがある区間の速度を対応づけました。詳細な座標がない渡り線や隣接軌道は簡略化しています。自列車が走る軌道は選択方向の形状を使い、対向列車が見える区間の隣接軌道はホーム幅を考慮して横に移した形状です。
- 東京中心部の東経139.75度、北緯35.68度を原点に、基準緯度の縮尺を補正した局所メルカトル座標を使っています。東が +X、北が −Z、上が +Y です。3D空間の1単位を1 m、通常再生の1秒をシミュレーションの1秒とし、走行距離を縮めていません。水平経路を2 mごとに補間し、地図の折れ点に伴う急旋回を緩和します。実際の測量図との一致を保証する精度ではありません。
- 地図の駅と走行位置は駅間ごとの進行率で対応付けます。運賃計算等に用いる営業キロ、国土数値情報の駅中心、OSMの停車位置に由来する距離はそれぞれ異なります。たとえば銀座～京橋の順方向は営業キロ0.7 km、3Dで約733 mです。

## 高さ・駅・トンネル

- 地表は[国土地理院ウェブサイトの標高タイル（DEM10B）](https://maps.gsi.go.jp/development/demtile.html)から駅付近・トンネル出入口の値を抽出し、近傍中央値を取って加工しました。利用条件は[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)を参照してください。ゲーム内の推定レール高さ・勾配は制作者による計算です。
- 都営106駅は[東京都交通局『都営交通のあらまし2025』12–13頁](https://www.kotsu.metro.tokyo.jp/about/service/aramashi2025/?pNo=14)のホーム形式と深さを参照しました。[東京都オープンデータ「都営地下鉄駅基本情報」](https://spec.api.metro.tokyo.lg.jp/spec/t000018d0000000053-d333e2c6d937e9d00e5020df88165d56-0)（CC BY 4.0）も方向別の照合に使いました。白金台・白金高輪・東中野で旧CSVと冊子の数値に差があり、新しい冊子を採用しました。三田駅は西高島平方面23.8 m、目黒方面17.6 m、六本木駅は外回り32.8 m、内回り42.3 mです。
- 東京メトロは共用区間や一部の[公表深度](https://tokyo-trip.org/spot/visiting/tk1623/)を使い、その他は[小川ほかの資料・表4](https://www.jstage.jst.go.jp/article/radioisotopes/57/5/57_5_313/_pdf#page=6)にある路線別平均深さとOSMの階層を基に推定しました。資料の対象外の副都心線と地上・高架区間には独自の推定値を使いました。
- 駅間の勾配はホーム上をおおむね水平とし、ポータルや橋の高さを加味しながら最大約34‰に収めるモデルです。隣接条件によって高さを調整した場所もあります。ゲームの停車駅一覧に表示する都営の深さは資料の値で、縦断図は高低差を強調した推定値です。
- 扉の開く側はOSMのホームと軌道の相対位置、都営のホーム形式、[らくらくおでかけネット](https://www.ecomo-rakuraku.jp/ja/)のホーム形状、[降り口ナビ](https://origuchi.webtool-japan.com/stations/)の資料を照合しました。列車によって使用番線が変わる駅は代表的な側を設定しています。ホーム幅・長さは記録を参考に車両と干渉しないように加工しました。番線の多い駅は選択した列車が使う部分を主に描画します。
- ホームの柱、内装、広告、改札への階段、ホームドア、信号機、トンネルの断面は独自の3D再構成です。実駅ごとの完全な建築模型ではありません。[銀座線の改装](https://www.tokyometro.jp/news/images_h/metroNews201016_72.pdf)、[荒川中川橋梁の構造](https://www.rail-travel.net/archives/1677)、[同橋の長さ](https://tokyo-trip.org/newstopics/arakawanakagawa-bridge/)などを参考にしました。橋の細部・橋脚・対岸の表現は簡略化しています。
- 地上ではOSMの建物外形を矩形に近似し、周辺と遠景で描画範囲を変えています。建物の高さが不明な場合には面積などから推定します。実在する各棟の外装を撮影して貼り付けたものではありません。

## 写真・走行映像と照合した箇所

- 銀座の黒い軌道壁と白黒の街並み、天井端の照明と着色ガラスは[銀座線ホームの写真](https://home.ginza.kokosil.net/en/archives/78670)と[照明学会の銀座駅事例](https://www.ieij.or.jp/atarashii-shomei/2020/pg_19.html)を参照しました。街並みは本作用の架空の版画です。京橋の採光と柱は[改装後の京橋駅](https://s.response.jp/article/img/2020/10/17/339451/1570471.html)、都庁前の円柱とホーム端の照明は[駅の訪問写真](https://ameblo.jp/s-limited-express/entry-12602522407.html)と[東京都交通局の構内図](https://www.kotsu.metro.tokyo.jp/subway/stations/tochomae.html)を参考に再構成しました。
- 銀座線の屋根や塗装、前面ガラスは[Nesnad 氏による走行映像](https://commons.wikimedia.org/wiki/File:Tokyo_Metro_Ginza_Line_Trains-2017-05-13.webm)と実車写真を見比べました。現在の駅施設を再現するための資料には当時の動画を使っていません。
- 荒川・中川周辺には、地図から抽出した水際と道路線形、既存の近景・遠景に含まれない建物1,688件を追加しました。382件に高さ・階数のタグがあり、残る1,306件は建物の面積から高さを近似しています。清砂大橋と首都高速の相対位置、鉄道橋の明色のトラス、鋼製の横桁、架線と川面の見え方は[鉄道プレスネットの現地取材](https://news.railway-pressnet.com/archives/64033)と[清砂大橋の構成資料](https://www.douroweb.jp/region13025/c136d_development.html)で照合しました。各主塔の位置、道路の高さ、樹木、護岸の細部は景観用の近似で、走行計算の入力には使いません。
- 参考写真・映像は観察用です。ゲーム素材や配布ファイルには収録していません。

## 地図とデータの利用条件

配信用の `city11-delta.bin` と `city13-delta.bin` は、下記の市街地タイルの座標を差分で可逆圧縮したものです。同じ ODbL 1.0 が適用されます。元の `city11.bin` と `city13.bin` も同梱しています。

地図は [OpenFreeMap](https://openfreemap.org/) のベクトルタイル、[OpenMapTiles](https://openmaptiles.org/) の地物区分を利用。街路・公園・水域を抽出し、独自の表示用に変換しました。© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。OSMに由来する加工データベース `city11.bin`、`city13.bin`、`courses.json`、`buildings.bin`、`sky.bin`、`riverside.bin` は [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) で提供します。追加資料由来の値の出典・加工方法は上記に記載しています。配布用の `dist/client/data` とソース版の `public/data` に機械可読な形で収録しています。各 .bin はgzip圧縮です。建物・河畔データはJSON、地図タイルは `scripts/basemap.py` に記したリトルエンディアンの16ビット列です。変換手順については [地図のデータ形式](../data/README.md) を参照してください。

## グラフィックと音

質感には [Poly Haven の CC0 素材](https://polyhaven.com/license) を使用しました。

| 素材 | 制作者 |
| --- | --- |
| [concrete_floor_03](https://polyhaven.com/a/concrete_floor_03) | Rob Tuytel, Matterfield |
| [concrete_slab_wall_02](https://polyhaven.com/a/concrete_slab_wall_02) | Amal Kumar |
| [concrete_wall_009](https://polyhaven.com/a/concrete_wall_009) | Charlotte Baglioni |
| [dresden_station_night](https://polyhaven.com/a/dresden_station_night) | Greg Zaal |
| [granite_tile_03](https://polyhaven.com/a/granite_tile_03) | Charlotte Baglioni |
| [gravel_floor](https://polyhaven.com/a/gravel_floor) | Jenelle van Heerden, Matterfield |
| [interior_tiles](https://polyhaven.com/a/interior_tiles) | Charlotte Baglioni |
| [kloofendal_38d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky) | Greg Zaal, Jarod Guest |
| [long_white_tiles](https://polyhaven.com/a/long_white_tiles) | Jenelle van Heerden, Sergej Majboroda |
| [metal_plate_02](https://polyhaven.com/a/metal_plate_02) | Rob Tuytel |
| [qwantani_dusk_1_puresky](https://polyhaven.com/a/qwantani_dusk_1_puresky) | Greg Zaal, Jarod Guest |

車両の立体形状・表示は独自制作です。[車両のデータと出典](trains.md)、[音響・録音クレジット](audio.md)、[運行データ](live.md)、[画像制作記録](art.md)に詳細があります。使用ライブラリとフォントのライセンスは [このフォルダ](./) に同梱しています。
