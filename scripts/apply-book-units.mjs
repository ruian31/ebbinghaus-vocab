import fs from 'node:fs/promises';
import path from 'node:path';
import { stampDictVersions } from './stamp-dict-versions.mjs';

const DICTS_DIR = path.resolve(process.cwd(), 'public/dicts');

/**
 * 12 本人教版中小学同步教材的精确「分册 -> 单元」起始词锚点。
 * 每个单元通过 startWord（在当前词书顺序中向后匹配首个完全一致词条）精确切分，
 * 确保与 public/dicts/*.json 词序 100% 对齐，无漏词、无重叠。
 */
export const TEXTBOOK_UNIT_SPECS = {
  'pep-grade-1': [
    // 一年级上册
    { id: '1a-u1', volume: '一年级上册', name: 'Unit 1', subtitle: 'School', startWord: 'book' },
    { id: '1a-u2', volume: '一年级上册', name: 'Unit 2', subtitle: 'Face', startWord: 'face' },
    { id: '1a-u3', volume: '一年级上册', name: 'Unit 3', subtitle: 'Animals', startWord: 'dog' },
    { id: '1a-u4', volume: '一年级上册', name: 'Unit 4', subtitle: 'Numbers', startWord: 'one' },
    { id: '1a-u5', volume: '一年级上册', name: 'Unit 5', subtitle: 'Colours', startWord: 'black' },
    { id: '1a-u6', volume: '一年级上册', name: 'Unit 6', subtitle: 'Fruit', startWord: 'apple' },
    // 一年级下册
    { id: '1b-u1', volume: '一年级下册', name: 'Unit 1', subtitle: 'Classroom', startWord: 'chair' },
    { id: '1b-u2', volume: '一年级下册', name: 'Unit 2', subtitle: 'Room', startWord: 'light' },
    { id: '1b-u3', volume: '一年级下册', name: 'Unit 3', subtitle: 'Toys', startWord: 'plane' },
    { id: '1b-u4', volume: '一年级下册', name: 'Unit 4', subtitle: 'Food', startWord: 'rice' },
    { id: '1b-u5', volume: '一年级下册', name: 'Unit 5', subtitle: 'Drink', startWord: 'juice' },
    { id: '1b-u6', volume: '一年级下册', name: 'Unit 6', subtitle: 'Clothes', startWord: 'shirt' },
  ],

  'pep-grade-2': [
    // 二年级上册
    { id: '2a-u1', volume: '二年级上册', name: 'Unit 1', subtitle: 'My Family', startWord: 'father' },
    { id: '2a-u2', volume: '二年级上册', name: 'Unit 2', subtitle: 'Boys and Girls', startWord: 'classmate' },
    { id: '2a-u3', volume: '二年级上册', name: 'Unit 3', subtitle: 'My Friends', startWord: 'big' },
    { id: '2a-u4', volume: '二年级上册', name: 'Unit 4', subtitle: 'In the Community', startWord: 'bookshop' },
    { id: '2a-u5', volume: '二年级上册', name: 'Unit 5', subtitle: 'In the Park', startWord: 'grass' },
    { id: '2a-u6', volume: '二年级上册', name: 'Unit 6', subtitle: 'Happy Holidays', startWord: 'Christmas' },
    // 二年级下册
    { id: '2b-u1', volume: '二年级下册', name: 'Unit 1', subtitle: 'Playtime', startWord: 'play football' },
    { id: '2b-u2', volume: '二年级下册', name: 'Unit 2', subtitle: 'Weather', startWord: 'rainy' },
    { id: '2b-u3', volume: '二年级下册', name: 'Unit 3', subtitle: 'Seasons', startWord: 'spring' },
    { id: '2b-u4', volume: '二年级下册', name: 'Unit 4', subtitle: 'Time', startWord: 'eleven' },
    { id: '2b-u5', volume: '二年级下册', name: 'Unit 5', subtitle: 'My Day', startWord: 'get up' },
    { id: '2b-u6', volume: '二年级下册', name: 'Unit 6', subtitle: 'My Week', startWord: 'Sunday' },
  ],

  'pep-grade-3': [
    // 三年级上册
    { id: '3a-u1', volume: '三年级上册', name: 'Unit 1', subtitle: 'Myself', startWord: 'my' },
    { id: '3a-u2', volume: '三年级上册', name: 'Unit 2', subtitle: 'My Body', startWord: 'body' },
    { id: '3a-u3', volume: '三年级上册', name: 'Unit 3', subtitle: 'Food', startWord: 'bread' },
    { id: '3a-u4', volume: '三年级上册', name: 'Unit 4', subtitle: 'Pets', startWord: 'duck' },
    { id: '3a-u5', volume: '三年级上册', name: 'Unit 5', subtitle: 'Clothes', startWord: 'cap' },
    { id: '3a-u6', volume: '三年级上册', name: 'Unit 6', subtitle: 'Birthdays', startWord: 'January' },
    // 三年级下册
    { id: '3b-u1', volume: '三年级下册', name: 'Unit 1', subtitle: 'School Subjects', startWord: 'Chinese' },
    { id: '3b-u2', volume: '三年级下册', name: 'Unit 2', subtitle: 'My School', startWord: 'classroom' },
    { id: '3b-u3', volume: '三年级下册', name: 'Unit 3', subtitle: 'After School Activities', startWord: 'after school' },
    { id: '3b-u4', volume: '三年级下册', name: 'Unit 4', subtitle: 'My Family', startWord: 'family' },
    { id: '3b-u5', volume: '三年级下册', name: 'Unit 5', subtitle: 'Family Activities', startWord: 'cooking dinner' },
    { id: '3b-u6', volume: '三年级下册', name: 'Unit 6', subtitle: 'My Home', startWord: 'home' },
  ],

  'pep-grade-4': [
    // 四年级上册
    { id: '4a-u1', volume: '四年级上册', name: 'Unit 1', subtitle: 'Sports and Games', startWord: 'running' },
    { id: '4a-u2', volume: '四年级上册', name: 'Unit 2', subtitle: 'On the Weekend', startWord: "visit one's grandparents" },
    { id: '4a-u3', volume: '四年级上册', name: 'Unit 3', subtitle: 'Transportation', startWord: 'usually' },
    { id: '4a-u4', volume: '四年级上册', name: 'Unit 4', subtitle: 'Asking for Help', startWord: 'pen' },
    { id: '4a-u5', volume: '四年级上册', name: 'Unit 5', subtitle: 'Safety', startWord: 'climb on the window ledge' },
    { id: '4a-u6', volume: '四年级上册', name: 'Unit 6', subtitle: 'Jobs', startWord: 'nurse' },
    // 四年级下册
    { id: '4b-u1', volume: '四年级下册', name: 'Unit 1', subtitle: 'My Neighbourhood', startWord: 'across from' },
    { id: '4b-u2', volume: '四年级下册', name: 'Unit 2', subtitle: 'Cities', startWord: 'city' },
    { id: '4b-u3', volume: '四年级下册', name: 'Unit 3', subtitle: 'Travel Plans', startWord: 'sea' },
    { id: '4b-u4', volume: '四年级下册', name: 'Unit 4', subtitle: 'Hobbies', startWord: 'reading' },
    { id: '4b-u5', volume: '四年级下册', name: 'Unit 5', subtitle: 'Free Time', startWord: 'go for a picnic' },
    { id: '4b-u6', volume: '四年级下册', name: 'Unit 6', subtitle: 'Countries', startWord: 'Canada' },
  ],

  'pep-grade-5': [
    // 五年级上册
    { id: '5a-u1', volume: '五年级上册', name: 'Unit 1', subtitle: 'Classmates', startWord: 'clever' },
    { id: '5a-u2', volume: '五年级上册', name: 'Unit 2', subtitle: 'Teachers', startWord: 'wear glasses' },
    { id: '5a-u3', volume: '五年级上册', name: 'Unit 3', subtitle: 'Animals', startWord: 'animal' },
    { id: '5a-u4', volume: '五年级上册', name: 'Unit 4', subtitle: 'Shopping Day', startWord: 'exercise book' },
    { id: '5a-u5', volume: '五年级上册', name: 'Unit 5', subtitle: 'TV Shows', startWord: 'wonderful' },
    { id: '5a-u6', volume: '五年级上册', name: 'Unit 6', subtitle: 'Chores', startWord: 'chore' },
    // 五年级下册
    { id: '5b-u1', volume: '五年级下册', name: 'Unit 1', subtitle: 'Keeping Healthy', startWord: 'too much' },
    { id: '5b-u2', volume: '五年级下册', name: 'Unit 2', subtitle: 'Special Days', startWord: "New Year's Day" },
    { id: '5b-u3', volume: '五年级下册', name: 'Unit 3', subtitle: 'Making Contact', startWord: 'send an email' },
    { id: '5b-u4', volume: '五年级下册', name: 'Unit 4', subtitle: 'Last Weekend', startWord: 'cleaned the window' },
    { id: '5b-u5', volume: '五年级下册', name: 'Unit 5', subtitle: 'Have a Great Trip', startWord: 'went to the beach' },
    { id: '5b-u6', volume: '五年级下册', name: 'Unit 6', subtitle: 'Growing Up', startWord: 'was born' },
  ],

  'pep-grade-6': [
    // 六年级上册
    { id: '6a-u1', volume: '六年级上册', name: 'Unit 1', subtitle: 'In China', startWord: 'morning tea' },
    { id: '6a-u2', volume: '六年级上册', name: 'Unit 2', subtitle: 'Around the World', startWord: 'London' },
    { id: '6a-u3', volume: '六年级上册', name: 'Unit 3', subtitle: 'Animal World', startWord: 'reptile' },
    { id: '6a-u4', volume: '六年级上册', name: 'Unit 4', subtitle: 'Feelings', startWord: 'scared' },
    { id: '6a-u5', volume: '六年级上册', name: 'Unit 5', subtitle: 'Famous People', startWord: 'inventor' },
    { id: '6a-u6', volume: '六年级上册', name: 'Unit 6', subtitle: 'Winter Vacation', startWord: 'dumpling' },
    // 六年级下册
    { id: '6b-u1', volume: '六年级下册', name: 'Unit 1', subtitle: 'Visiting Canada', startWord: 'live' },
    { id: '6b-u2', volume: '六年级下册', name: 'Unit 2', subtitle: 'All Around Me', startWord: 'show ... around' },
    { id: '6b-u3', volume: '六年级下册', name: 'Unit 3', subtitle: 'Daily Life', startWord: 'volunteer' },
    { id: '6b-u4', volume: '六年级下册', name: 'Unit 4', subtitle: 'Free Time', startWord: 'hockey' },
    { id: '6b-u5', volume: '六年级下册', name: 'Unit 5', subtitle: 'Nature and Culture', startWord: 'beaver' },
    { id: '6b-u6', volume: '六年级下册', name: 'Unit 6', subtitle: 'Summer Vacation', startWord: 'English-Chinese dictionary' },
  ],

  'pep-junior-7': [
    // 七年级上册
    { id: '7a-su1', volume: '七年级上册', name: 'Starter Unit 1', subtitle: 'Good morning!', startWord: 'good' },
    { id: '7a-su2', volume: '七年级上册', name: 'Starter Unit 2', subtitle: "What's this in English?", startWord: 'what' },
    { id: '7a-su3', volume: '七年级上册', name: 'Starter Unit 3', subtitle: 'What color is it?', startWord: 'color' },
    { id: '7a-u1', volume: '七年级上册', name: 'Unit 1', subtitle: "My name's Gina", startWord: 'name' },
    { id: '7a-u2', volume: '七年级上册', name: 'Unit 2', subtitle: 'This is my sister', startWord: 'sister' },
    { id: '7a-u3', volume: '七年级上册', name: 'Unit 3', subtitle: 'Is this your pencil?', startWord: 'pencil' },
    { id: '7a-u4', volume: '七年级上册', name: 'Unit 4', subtitle: "Where's my schoolbag?", startWord: 'where' },
    { id: '7a-u5', volume: '七年级上册', name: 'Unit 5', subtitle: 'Do you have a soccer ball?', startWord: 'do' },
    { id: '7a-u6', volume: '七年级上册', name: 'Unit 6', subtitle: 'Do you like bananas?', startWord: 'banana' },
    { id: '7a-u7', volume: '七年级上册', name: 'Unit 7', subtitle: 'How much are these socks?', startWord: 'much' },
    { id: '7a-u8', volume: '七年级上册', name: 'Unit 8', subtitle: 'When is your birthday?', startWord: 'when' },
    { id: '7a-u9', volume: '七年级上册', name: 'Unit 9', subtitle: 'My favorite subject is science', startWord: 'favorite' },
    // 七年级下册
    { id: '7b-u1', volume: '七年级下册', name: 'Unit 1', subtitle: 'Can you play the guitar?', startWord: 'guitar' },
    { id: '7b-u2', volume: '七年级下册', name: 'Unit 2', subtitle: 'What time do you go to school?', startWord: 'up' },
    { id: '7b-u3', volume: '七年级下册', name: 'Unit 3', subtitle: 'How do you get to school?', startWord: 'train' },
    { id: '7b-u4', volume: '七年级下册', name: 'Unit 4', subtitle: "Don't eat in class", startWord: 'rule' },
    { id: '7b-u5', volume: '七年级下册', name: 'Unit 5', subtitle: 'Why do you like pandas?', startWord: 'panda' },
    { id: '7b-u6', volume: '七年级下册', name: 'Unit 6', subtitle: "I'm watching TV", startWord: 'newspaper' },
    { id: '7b-u7', volume: '七年级下册', name: 'Unit 7', subtitle: "It's raining!", startWord: 'rain' },
    { id: '7b-u8', volume: '七年级下册', name: 'Unit 8', subtitle: 'Is there a post office near here?', startWord: 'post' },
    { id: '7b-u9', volume: '七年级下册', name: 'Unit 9', subtitle: 'What does he look like?', startWord: 'curly' },
    { id: '7b-u10', volume: '七年级下册', name: 'Unit 10', subtitle: "I'd like some noodles", startWord: 'noodle' },
    { id: '7b-u11', volume: '七年级下册', name: 'Unit 11', subtitle: 'How was your school trip?', startWord: 'cow' },
    { id: '7b-u12', volume: '七年级下册', name: 'Unit 12', subtitle: 'What did you do last weekend?', startWord: 'camp' },
  ],

  'pep-junior-8': [
    // 八年级上册
    { id: '8a-u1', volume: '八年级上册', name: 'Unit 1', subtitle: 'Where did you go on vacation?', startWord: 'anyone' },
    { id: '8a-u2', volume: '八年级上册', name: 'Unit 2', subtitle: 'How often do you exercise?', startWord: 'housework' },
    { id: '8a-u3', volume: '八年级上册', name: 'Unit 3', subtitle: "I'm more outgoing than my sister", startWord: 'outgoing' },
    { id: '8a-u4', volume: '八年级上册', name: 'Unit 4', subtitle: "What's the best movie theater?", startWord: 'theater' },
    { id: '8a-u5', volume: '八年级上册', name: 'Unit 5', subtitle: 'Do you want to watch a game show?', startWord: 'sitcom' },
    { id: '8a-u6', volume: '八年级上册', name: 'Unit 6', subtitle: "I'm going to study computer science", startWord: 'grow up' },
    { id: '8a-u7', volume: '八年级上册', name: 'Unit 7', subtitle: 'Will people have robots?', startWord: 'paper' },
    { id: '8a-u8', volume: '八年级上册', name: 'Unit 8', subtitle: 'How do you make a banana milk shake?', startWord: 'shake' },
    { id: '8a-u9', volume: '八年级上册', name: 'Unit 9', subtitle: 'Can you come to my party?', startWord: 'prepare' },
    { id: '8a-u10', volume: '八年级上册', name: 'Unit 10', subtitle: "If you go to the party, you'll have a great time!", startWord: 'meeting' },
    // 八年级下册
    { id: '8b-u1', volume: '八年级下册', name: 'Unit 1', subtitle: "What's the matter?", startWord: 'matter' },
    { id: '8b-u2', volume: '八年级下册', name: 'Unit 2', subtitle: "I'll help to clean up the city parks", startWord: 'clean up' },
    { id: '8b-u3', volume: '八年级下册', name: 'Unit 3', subtitle: 'Could you please clean your room?', startWord: 'rubbish' },
    { id: '8b-u4', volume: '八年级下册', name: 'Unit 4', subtitle: "Why don't you talk to your parents?", startWord: 'allow' },
    { id: '8b-u5', volume: '八年级下册', name: 'Unit 5', subtitle: 'What were you doing when the rainstorm came?', startWord: 'rainstorm' },
    { id: '8b-u6', volume: '八年级下册', name: 'Unit 6', subtitle: 'An old man tried to move the mountains', startWord: 'shoot' },
    { id: '8b-u7', volume: '八年级下册', name: 'Unit 7', subtitle: "What's the highest mountain in the world?", startWord: 'square' },
    { id: '8b-u8', volume: '八年级下册', name: 'Unit 8', subtitle: 'Have you read Treasure Island yet?', startWord: 'treasure' },
    { id: '8b-u9', volume: '八年级下册', name: 'Unit 9', subtitle: 'Have you ever been to a museum?', startWord: 'amusement' },
    { id: '8b-u10', volume: '八年级下册', name: 'Unit 10', subtitle: "I've had this bike for three years", startWord: 'yard' },
  ],

  'pep-junior-9': [
    // 九年级全一册
    { id: '9-u1', volume: '九年级全一册', name: 'Unit 1', subtitle: 'How can we become good learners?', startWord: 'textbook' },
    { id: '9-u2', volume: '九年级全一册', name: 'Unit 2', subtitle: 'I think that mooncakes are delicious!', startWord: 'lantern' },
    { id: '9-u3', volume: '九年级全一册', name: 'Unit 3', subtitle: 'Could you please tell me where the restrooms are?', startWord: 'restroom' },
    { id: '9-u4', volume: '九年级全一册', name: 'Unit 4', subtitle: 'I used to be afraid of the dark', startWord: 'humorous' },
    { id: '9-u5', volume: '九年级全一册', name: 'Unit 5', subtitle: 'What are the shirts made of?', startWord: 'material' },
    { id: '9-u6', volume: '九年级全一册', name: 'Unit 6', subtitle: 'When was it invented?', startWord: 'heel' },
    { id: '9-u7', volume: '九年级全一册', name: 'Unit 7', subtitle: 'Teenagers should be allowed to choose their own clothes', startWord: 'smoke' },
    { id: '9-u8', volume: '九年级全一册', name: 'Unit 8', subtitle: 'It must belong to Carla', startWord: 'truck' },
    { id: '9-u9', volume: '九年级全一册', name: 'Unit 9', subtitle: 'I like music that I can dance to', startWord: 'prefer' },
    { id: '9-u10', volume: '九年级全一册', name: 'Unit 10', subtitle: "You're supposed to shake hands", startWord: 'custom' },
    { id: '9-u11', volume: '九年级全一册', name: 'Unit 11', subtitle: 'Sad movies make me cry', startWord: 'the more ... the more' },
    { id: '9-u12', volume: '九年级全一册', name: 'Unit 12', subtitle: 'Life is full of the unexpected', startWord: 'backpack' },
    { id: '9-u13', volume: '九年级全一册', name: 'Unit 13', subtitle: "We're trying to save the earth!", startWord: 'litter' },
    { id: '9-u14', volume: '九年级全一册', name: 'Unit 14', subtitle: 'I remember meeting all of you in Grade 7', startWord: 'Survey' },
  ],

  'pep-senior-1': [
    // 必修 1
    { id: 'b1-u1', volume: '必修 1', name: 'Unit 1', subtitle: 'Friendship', startWord: 'survey' },
    { id: 'b1-u2', volume: '必修 1', name: 'Unit 2', subtitle: 'English around the world', startWord: 'subway' },
    { id: 'b1-u3', volume: '必修 1', name: 'Unit 3', subtitle: 'Travel journal', startWord: 'journal' },
    { id: 'b1-u4', volume: '必修 1', name: 'Unit 4', subtitle: 'Earthquakes', startWord: 'earthquake' },
    { id: 'b1-u5', volume: '必修 1', name: 'Unit 5', subtitle: 'Nelson Mandela — a modern hero', startWord: 'Nelson Mandela' },
    // 必修 2
    { id: 'b2-u1', volume: '必修 2', name: 'Unit 1', subtitle: 'Cultural relics', startWord: 'cultural' },
    { id: 'b2-u2', volume: '必修 2', name: 'Unit 2', subtitle: 'The Olympic Games', startWord: 'ancient' },
    { id: 'b2-u3', volume: '必修 2', name: 'Unit 3', subtitle: 'Computers', startWord: 'abacus' },
    { id: 'b2-u4', volume: '必修 2', name: 'Unit 4', subtitle: 'Wildlife protection', startWord: 'wildlife' },
    { id: 'b2-u5', volume: '必修 2', name: 'Unit 5', subtitle: 'Music', startWord: 'classical' },
  ],

  'pep-senior-2': [
    // 必修 3
    { id: 'b3-u1', volume: '必修 3', name: 'Unit 1', subtitle: 'Festivals around the world', startWord: 'take place' },
    { id: 'b3-u2', volume: '必修 3', name: 'Unit 2', subtitle: 'Healthy eating', startWord: 'Diet' },
    { id: 'b3-u3', volume: '必修 3', name: 'Unit 3', subtitle: 'The Million Pound Bank Note', startWord: 'Mark Twain' },
    { id: 'b3-u4', volume: '必修 3', name: 'Unit 4', subtitle: 'Astronomy: the science of the stars', startWord: 'astronomy' },
    { id: 'b3-u5', volume: '必修 3', name: 'Unit 5', subtitle: 'Canada — "The True North"', startWord: 'multicultural' },
    // 必修 4
    { id: 'b4-u1', volume: '必修 4', name: 'Unit 1', subtitle: 'Women of achievement', startWord: 'achievement' },
    { id: 'b4-u2', volume: '必修 4', name: 'Unit 2', subtitle: 'Working the land', startWord: 'statistic' },
    { id: 'b4-u3', volume: '必修 4', name: 'Unit 3', subtitle: 'A taste of English humour', startWord: 'humour' },
    { id: 'b4-u4', volume: '必修 4', name: 'Unit 4', subtitle: 'Body language', startWord: 'statement' },
    { id: 'b4-u5', volume: '必修 4', name: 'Unit 5', subtitle: 'Theme parks', startWord: 'theme' },
  ],

  'pep-senior-3': [
    // 必修 5
    { id: 'b5-u1', volume: '必修 5', name: 'Unit 1', subtitle: 'Great scientists', startWord: 'characteristic' },
    { id: 'b5-u2', volume: '必修 5', name: 'Unit 2', subtitle: 'The United Kingdom', startWord: 'unite' },
    { id: 'b5-u3', volume: '必修 5', name: 'Unit 3', subtitle: 'Life in the future', startWord: 'aspect' },
    { id: 'b5-u4', volume: '必修 5', name: 'Unit 4', subtitle: 'Making the news', startWord: 'journalist' },
    { id: 'b5-u5', volume: '必修 5', name: 'Unit 5', subtitle: 'First aid', startWord: 'aid' },
    // 选修 6
    { id: 'b6-u1', volume: '选修 6', name: 'Unit 1', subtitle: 'Art', startWord: 'realistic' },
    { id: 'b6-u2', volume: '选修 6', name: 'Unit 2', subtitle: 'Poems', startWord: 'poetry' },
    { id: 'b6-u3', volume: '选修 6', name: 'Unit 3', subtitle: 'A healthy life', startWord: 'cigarette' },
    { id: 'b6-u4', volume: '选修 6', name: 'Unit 4', subtitle: 'Global warming', startWord: 'consume' },
    { id: 'b6-u5', volume: '选修 6', name: 'Unit 5', subtitle: 'The power of nature', startWord: 'volcano' },
  ],
};

function resolveUnitRanges(bookId, entries, specs) {
  const ranges = [];
  let cursor = 0;

  for (let sIdx = 0; sIdx < specs.length; sIdx++) {
    const spec = specs[sIdx];
    const targetLower = spec.startWord.toLowerCase();
    let foundIdx = -1;
    for (let i = cursor; i < entries.length; i++) {
      if (String(entries[i].w || '').trim() === spec.startWord) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx === -1) {
      for (let i = cursor; i < entries.length; i++) {
        if (String(entries[i].w || '').trim().toLowerCase() === targetLower) {
          foundIdx = i;
          break;
        }
      }
    }
    if (foundIdx === -1) {
      throw new Error(`[${bookId}] 未找到单元 ${spec.id} (${spec.volume} ${spec.name}) 起始词 "${spec.startWord}" (从下标 ${cursor} 起)`);
    }
    if (sIdx === 0 && foundIdx !== 0) {
      throw new Error(`[${bookId}] 首个单元 ${spec.id} 起始词 "${spec.startWord}" 位于下标 ${foundIdx} 而非 0`);
    }
    ranges.push({ ...spec, startIndex: foundIdx });
    cursor = foundIdx + 1;
  }

  return ranges.map((r, i) => {
    const endIndex = i + 1 < ranges.length ? ranges[i + 1].startIndex : entries.length;
    return {
      ...r,
      endIndex,
      count: endIndex - r.startIndex,
    };
  });
}

export async function applyBookUnits(dictsDir = DICTS_DIR) {
  const indexPath = path.join(dictsDir, 'index.json');
  const catalog = JSON.parse(await fs.readFile(indexPath, 'utf8'));
  const summary = [];

  for (const book of catalog) {
    const specs = TEXTBOOK_UNIT_SPECS[book.id];
    if (!specs) {
      delete book.units;
      continue;
    }

    const fileName = path.basename(String(book.file || ''));
    const dictPath = path.join(dictsDir, fileName);
    const entries = JSON.parse(await fs.readFile(dictPath, 'utf8'));
    const ranges = resolveUnitRanges(book.id, entries, specs);

    let assignedCount = 0;
    for (const r of ranges) {
      if (r.count <= 0) {
        throw new Error(`[${book.id}] 单元 ${r.id} 词数为 0`);
      }
      for (let i = r.startIndex; i < r.endIndex; i++) {
        entries[i].u = r.id;
        assignedCount++;
      }
    }

    if (assignedCount !== entries.length) {
      throw new Error(`[${book.id}] 单元覆盖数 (${assignedCount}) 与词书总数 (${entries.length}) 不一致`);
    }

    await fs.writeFile(dictPath, JSON.stringify(entries), 'utf8');

    book.units = ranges.map((r) => ({
      id: r.id,
      name: r.name,
      subtitle: r.subtitle,
      volume: r.volume,
      count: r.count,
    }));

    summary.push({
      bookId: book.id,
      name: book.name,
      total: entries.length,
      volumes: Array.from(new Set(ranges.map((r) => r.volume))),
      units: ranges.map((r) => ({
        id: r.id,
        volume: r.volume,
        name: r.name,
        count: r.count,
        first: entries[r.startIndex].w,
        last: entries[r.endIndex - 1].w,
      })),
    });
  }

  await fs.writeFile(indexPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  const stampResult = await stampDictVersions(dictsDir);
  return { summary, stampResult };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  applyBookUnits()
    .then(({ summary, stampResult }) => {
      for (const item of summary) {
        console.log(`\n✓ ${item.bookId} | ${item.name} (${item.total}词, ${item.volumes.join(' / ')}, ${item.units.length}单元)`);
        for (const u of item.units) {
          console.log(`    ${u.volume} · ${u.name.padEnd(14)} ${String(u.count).padStart(3)}词  [${u.first} .. ${u.last}]`);
        }
      }
      console.log(`\n✓ 版本签名已更新（变更 ${stampResult.updated}/${stampResult.total} 本词书）`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
