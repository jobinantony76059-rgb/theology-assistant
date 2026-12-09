// Fixed-date days of the Church year, for India.
// Latin: the General Roman Calendar with the Indian proper (CCBI). Syro-Malabar: main feasts, saints of Kerala and fasts.
// Rank: S = solemnity, F = feast, M = memorial, O = optional memorial, D = devotion or popular feast, X = fast day.
// Rite: L = Latin, SM = Syro-Malabar, B = both.
export type Rank = 'S' | 'F' | 'M' | 'O' | 'D' | 'X';
export type Rite = 'L' | 'SM' | 'B';
export interface Fixed {
  m: number;
  d: number;
  t: string;
  r: Rank;
  rite: Rite;
  /** Liturgical colour if it differs from the season (white, red). */
  c?: 'white' | 'red';
  /** A feast of the Lord: on a Sunday in Ordinary Time it replaces the Sunday. */
  lord?: boolean;
}

const f = (m: number, d: number, t: string, r: Rank, rite: Rite = 'L', c?: 'white' | 'red', lord?: boolean): Fixed => ({ m, d, t, r, rite, c, lord });

export const FIXED: Fixed[] = [
  // January
  f(1, 1, 'Mary, the Holy Mother of God', 'S', 'B', 'white'),
  f(1, 2, 'Sts Basil the Great and Gregory Nazianzen, bishops and doctors', 'M'),
  f(1, 3, 'St Kuriakose Elias Chavara, priest (founder of the CMI)', 'F', 'SM', 'white'),
  f(1, 3, 'St Kuriakose Elias Chavara, priest', 'M', 'L', 'white'),
  f(1, 3, 'The Most Holy Name of Jesus', 'O'),
  f(1, 6, 'Denha: the Baptism and Manifestation of the Lord (Epiphany)', 'S', 'SM', 'white'),
  f(1, 7, 'St Raymond of Penyafort, priest', 'O'),
  f(1, 13, 'St Hilary, bishop and doctor', 'O'),
  f(1, 14, 'St Devasahayam (Lazarus), martyr', 'M', 'L', 'red'),
  f(1, 16, 'St Joseph Vaz, priest', 'M', 'L', 'white'),
  f(1, 17, 'St Anthony, abbot', 'M'),
  f(1, 20, 'St Sebastian, martyr', 'O', 'L', 'red'),
  f(1, 20, 'St Sebastian, martyr (popular feast in Kerala)', 'D', 'SM', 'red'),
  f(1, 21, 'St Agnes, virgin and martyr', 'M', 'L', 'red'),
  f(1, 24, 'St Francis de Sales, bishop and doctor', 'M'),
  f(1, 25, 'The Conversion of St Paul, apostle', 'F', 'L', 'white'),
  f(1, 26, 'Sts Timothy and Titus, bishops', 'M'),
  f(1, 28, 'St Thomas Aquinas, priest and doctor', 'M', 'B'),
  f(1, 31, 'St John Bosco, priest', 'M'),
  // February
  f(2, 2, 'The Presentation of the Lord', 'F', 'B', 'white', true),
  f(2, 3, 'St Blaise, bishop and martyr', 'O', 'L', 'red'),
  f(2, 5, 'St Agatha, virgin and martyr', 'M', 'L', 'red'),
  f(2, 6, 'Sts Paul Miki and companions, martyrs; St Gonsalo Garcia, martyr', 'M', 'L', 'red'),
  f(2, 10, 'St Scholastica, virgin', 'M'),
  f(2, 11, 'Our Lady of Lourdes', 'O'),
  f(2, 14, 'Sts Cyril, monk, and Methodius, bishop', 'M'),
  f(2, 22, 'The Chair of St Peter, apostle', 'F', 'L', 'white'),
  f(2, 23, 'St Polycarp, bishop and martyr', 'M', 'L', 'red'),
  // March
  f(3, 7, 'Sts Perpetua and Felicity, martyrs', 'M', 'L', 'red'),
  f(3, 19, 'St Joseph, Spouse of the Blessed Virgin Mary', 'S', 'B', 'white'),
  f(3, 25, 'The Annunciation of the Lord', 'S', 'B', 'white'),
  // April
  f(4, 7, 'St John Baptist de la Salle, priest', 'M'),
  f(4, 11, 'St Stanislaus, bishop and martyr', 'M', 'L', 'red'),
  f(4, 23, 'St George, martyr', 'O', 'L', 'red'),
  f(4, 23, 'St George, martyr (popular feast in Kerala)', 'D', 'SM', 'red'),
  f(4, 25, 'St Mark, evangelist', 'F', 'L', 'red'),
  f(4, 29, 'St Catherine of Siena, virgin and doctor', 'M'),
  // May
  f(5, 1, 'St Joseph the Worker', 'O'),
  f(5, 2, 'St Athanasius, bishop and doctor', 'M'),
  f(5, 3, 'Sts Philip and James, apostles', 'F', 'L', 'red'),
  f(5, 13, 'Our Lady of Fatima', 'O'),
  f(5, 14, 'St Matthias, apostle', 'F', 'L', 'red'),
  f(5, 26, 'St Philip Neri, priest', 'M'),
  f(5, 31, 'The Visitation of the Blessed Virgin Mary', 'F', 'L', 'white'),
  // June
  f(6, 1, 'St Justin, martyr', 'M', 'L', 'red'),
  f(6, 3, 'Sts Charles Lwanga and companions, martyrs', 'M', 'L', 'red'),
  f(6, 5, 'St Boniface, bishop and martyr', 'M', 'L', 'red'),
  f(6, 8, 'St Mariam Thresia, virgin', 'F', 'SM', 'white'),
  f(6, 9, 'St Ephrem, deacon and doctor', 'O', 'B'),
  f(6, 11, 'St Barnabas, apostle', 'M', 'L', 'red'),
  f(6, 13, 'St Anthony of Padua, priest and doctor', 'M', 'B'),
  f(6, 21, 'St Aloysius Gonzaga, religious', 'M'),
  f(6, 24, 'The Nativity of St John the Baptist', 'S', 'B', 'white'),
  f(6, 28, 'St Irenaeus, bishop and doctor', 'M', 'L', 'red'),
  f(6, 29, 'Sts Peter and Paul, apostles', 'S', 'B', 'red'),
  // July
  f(7, 3, 'Dukrana of St Thomas the Apostle, Father in Faith of India (Syro-Malabar Church Day)', 'S', 'SM', 'red'),
  f(7, 3, 'St Thomas, apostle (Apostle of India)', 'F', 'L', 'red'),
  f(7, 11, 'St Benedict, abbot', 'M'),
  f(7, 15, 'St Bonaventure, bishop and doctor', 'M'),
  f(7, 16, 'Our Lady of Mount Carmel', 'O', 'B'),
  f(7, 22, 'St Mary Magdalene', 'F', 'L', 'white'),
  f(7, 25, 'St James, apostle', 'F', 'L', 'red'),
  f(7, 26, 'Sts Joachim and Anne, parents of the Blessed Virgin Mary', 'M'),
  f(7, 28, 'St Alphonsa of the Immaculate Conception, virgin', 'F', 'SM', 'white'),
  f(7, 28, 'St Alphonsa of the Immaculate Conception, virgin', 'O', 'L', 'white'),
  f(7, 29, 'Sts Martha, Mary and Lazarus', 'M'),
  f(7, 31, 'St Ignatius of Loyola, priest', 'M'),
  // August
  f(8, 1, 'St Alphonsus Liguori, bishop and doctor', 'M'),
  f(8, 4, 'St John Mary Vianney, priest', 'M'),
  f(8, 6, 'The Transfiguration of the Lord', 'F', 'B', 'white', true),
  f(8, 8, 'St Dominic, priest', 'M'),
  f(8, 10, 'St Lawrence, deacon and martyr', 'F', 'L', 'red'),
  f(8, 11, 'St Clare, virgin', 'M'),
  f(8, 14, 'St Maximilian Kolbe, priest and martyr', 'M', 'L', 'red'),
  f(8, 15, 'The Assumption of the Blessed Virgin Mary', 'S', 'B', 'white'),
  f(8, 20, 'St Bernard, abbot and doctor', 'M'),
  f(8, 21, 'St Pius X, pope', 'M'),
  f(8, 22, 'The Queenship of the Blessed Virgin Mary', 'M'),
  f(8, 24, 'St Bartholomew, apostle', 'F', 'L', 'red'),
  f(8, 27, 'St Monica', 'M'),
  f(8, 28, 'St Augustine, bishop and doctor', 'M'),
  f(8, 29, 'The Passion of St John the Baptist', 'M', 'L', 'red'),
  f(8, 29, 'St Euphrasia of the Sacred Heart, virgin', 'F', 'SM', 'white'),
  // September
  f(9, 1, 'Eight-day fast of Mary begins (Ettu Nombu, 1 to 8 September)', 'X', 'SM'),
  f(9, 3, 'St Gregory the Great, pope and doctor', 'M'),
  f(9, 5, 'St Teresa of Calcutta, virgin', 'M', 'L', 'white'),
  f(9, 8, 'The Nativity of the Blessed Virgin Mary', 'F', 'B', 'white'),
  f(9, 13, 'St John Chrysostom, bishop and doctor', 'M'),
  f(9, 14, 'The Exaltation of the Holy Cross (Sliba)', 'F', 'B', 'red', true),
  f(9, 15, 'Our Lady of Sorrows', 'M'),
  f(9, 16, 'Sts Cornelius, pope, and Cyprian, bishop, martyrs', 'M', 'L', 'red'),
  f(9, 20, 'Sts Andrew Kim Taegon, Paul Chong Hasang and companions, martyrs', 'M', 'L', 'red'),
  f(9, 21, 'St Matthew, apostle and evangelist', 'F', 'L', 'red'),
  f(9, 23, 'St Pius of Pietrelcina (Padre Pio), priest', 'M'),
  f(9, 27, 'St Vincent de Paul, priest', 'M'),
  f(9, 29, 'Sts Michael, Gabriel and Raphael, archangels', 'F', 'L', 'white'),
  f(9, 30, 'St Jerome, priest and doctor', 'M'),
  // October
  f(10, 1, 'St Thérèse of the Child Jesus, virgin and doctor', 'M', 'B'),
  f(10, 2, 'The Holy Guardian Angels', 'M'),
  f(10, 4, 'St Francis of Assisi', 'M', 'B'),
  f(10, 7, 'Our Lady of the Rosary', 'M', 'B'),
  f(10, 15, 'St Teresa of Jesus (of Avila), virgin and doctor', 'M'),
  f(10, 16, 'Blessed Kunjachan (Augustine Thevarparampil), priest', 'D', 'SM'),
  f(10, 17, 'St Ignatius of Antioch, bishop and martyr', 'M', 'L', 'red'),
  f(10, 18, 'St Luke, evangelist', 'F', 'L', 'red'),
  f(10, 22, 'St John Paul II, pope', 'O'),
  f(10, 28, 'Sts Simon and Jude, apostles', 'F', 'L', 'red'),
  // November
  f(11, 1, 'All Saints', 'S', 'B', 'white'),
  f(11, 2, 'The Commemoration of All the Faithful Departed (All Souls)', 'F', 'L', undefined, true), // kept even on a Sunday
  f(11, 4, 'St Charles Borromeo, bishop', 'M'),
  f(11, 9, 'The Dedication of the Lateran Basilica', 'F', 'L', 'white', true),
  f(11, 10, 'St Leo the Great, pope and doctor', 'M'),
  f(11, 11, 'St Martin of Tours, bishop', 'M'),
  f(11, 12, 'St Josaphat, bishop and martyr', 'M', 'L', 'red'),
  f(11, 17, 'St Elizabeth of Hungary, religious', 'M'),
  f(11, 21, 'The Presentation of the Blessed Virgin Mary', 'M'),
  f(11, 22, 'St Cecilia, virgin and martyr', 'M', 'L', 'red'),
  f(11, 24, 'Sts Andrew Dung-Lac and companions, martyrs', 'M', 'L', 'red'),
  f(11, 30, 'St Andrew, apostle', 'F', 'L', 'red'),
  // December
  f(12, 1, 'Twenty-five-day fast before Christmas begins (1 to 24 December)', 'X', 'SM'),
  f(12, 3, 'St Francis Xavier, priest (Patron of the Missions)', 'F', 'L', 'white'),
  f(12, 7, 'St Ambrose, bishop and doctor', 'M'),
  f(12, 8, 'The Immaculate Conception of the Blessed Virgin Mary', 'S', 'B', 'white'),
  f(12, 12, 'Our Lady of Guadalupe', 'O'),
  f(12, 13, 'St Lucy, virgin and martyr', 'M', 'L', 'red'),
  f(12, 14, 'St John of the Cross, priest and doctor', 'M'),
  f(12, 25, 'The Nativity of the Lord: Christmas (Yeldo)', 'S', 'B', 'white'),
  f(12, 26, 'St Stephen, the first martyr', 'F', 'B', 'red'),
  f(12, 27, 'St John, apostle and evangelist', 'F', 'L', 'white'),
  f(12, 28, 'The Holy Innocents, martyrs', 'F', 'L', 'red'),
];
