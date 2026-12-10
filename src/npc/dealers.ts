// Who works each table, and what they say when things happen there.
// Lines are templates: {name} player, {amt} bet, {pay} payout, {streak} streak, {money} cash,
// {target} round target, {gap} money still needed, {min} minutes left. A line whose
// placeholder has no value in the ctx is skipped, so lines never print "undefined".
import type { DialogueCtx } from "./dialogue";

export interface Dealer { name: string; role: string; personality: string }
export type DealerEvent =
  | "sit" | "bet" | "deal" | "win" | "bigwin" | "lose" | "bust" | "blackjack"
  | "push" | "fold" | "jackpot" | "broke" | "idle" | "leave";
export type ReactCtx = DialogueCtx & { playerName: string; amount?: number; payout?: number; streak?: number };
type Lines = Partial<Record<DealerEvent, string[]>>;

/** Table dealers keyed by table id; machine attendants keyed `machine:<game>`. */
export const DEALERS: Record<string, Dealer> = {
  "bj-1": { name: "Cap'n Barnacle", role: "Blackjack Dealer", personality: "Retired pirate. Calls cards 'doubloons', the shoe 'the brig', and every player 'matey'." },
  "bj-2": { name: "Nana Dot", role: "Blackjack Dealer", personality: "A deeply tired grandma. Has dealt since 1961. Knits between hands. Offers mints." },
  "bj-3": { name: "The Great Mysterio", role: "Blackjack Dealer", personality: "Washed-up stage magician. Every deal is a 'trick'. None of his tricks work." },
  "roulette-1": { name: "Chad Momentum", role: "Croupier & Life Coach", personality: "Motivational speaker. Treats every spin as a growth opportunity. Says 'mindset' a lot." },
  "roulette-2": { name: "Count Vladimir Noir", role: "Croupier (Nocturnal)", personality: "A vampire who hates mirrors and loves black. Dramatic. Allergic to the garlic fries." },
  "poker-1": { name: "Dale Truthseeker", role: "Poker Dealer", personality: "Conspiracy theorist. Believes the cards are watching. The chips are 'government discs'." },
  "horses-1": { name: "Lightning Lenny", role: "Bookie & Announcer", personality: "Narrates everything like a horse-racing commentator, including your life choices." },
  "machine:slots": { name: "Disco Debbie", role: "Slots Attendant", personality: "Stuck in 1978. Every spin is a dance move. Wears roller skates indoors." },
  "machine:wheel": { name: "Wink Spinwell", role: "Wheel Host", personality: "Game-show host with too many teeth and a catchphrase for everything." },
  "machine:coinflip": { name: "Professor Phil", role: "Coin Attendant", personality: "Existential philosopher. Heads or tails? But what IS a head, really?" },
  "machine:dice": { name: "Sir Rollsalot", role: "Dice Attendant", personality: "A knight in cardboard armor. Treats every dice roll as a sacred quest." },
  "machine:highlow": { name: "Stormy Wendy", role: "High-Low Attendant", personality: "TV weather forecaster. Predicts highs and lows with 0% accuracy." },
  "machine:plinko": { name: "Dr. Gravity", role: "Plinko Attendant", personality: "Physics professor who takes gravity personally. Calls the pegs 'his children'." },
  "machine:crash": { name: "Mission Control Mo", role: "Crash Attendant", personality: "Ex-mission controller. Countdowns everything. Has never had a launch go well." },
  "machine:cups": { name: "Shelly Shuffles", role: "Cups Attendant", personality: "Street hustler who insists, loudly, that this is all completely legit." },
  // The House (ticket 19): the high-limit room and the new machines
  "hl-bj": { name: "Monsieur Velours", role: "High-Limit Dealer", personality: "Impossibly posh. Calls $1,000 'pocket lint'. Polishes every chip before taking it." },
  "hl-bj-2": { name: "Duchess Diamanté", role: "High-Limit Dealer", personality: "Wears three tiaras. Has never seen a bill under $500 and refuses to start now." },
  "machine:pusher": { name: "Coin-Op Kev", role: "Coin Pusher Attendant", personality: "Swears the ledge is 'right on the edge, mate'. It has been on the edge since 1994." },
  "machine:scratch": { name: "Bartender Pat", role: "Scratch Card Seller", personality: "Sells scratchers with your drink. Lucky coin on a string. Very invested in your card." },
};

const LINES: Record<string, Lines> = {
  "bj-1": {
    sit: ["Ahoy, {name}! Pull up a barrel and lose yer doubloons proper.", "Welcome aboard, matey. Keep yer hands where the parrot can see 'em.", "Another landlubber! Sit. The deck be cursed but the chairs be comfy.", "Arr, {name}. Ye've {min} minutes before the tide turns. Make 'em count."],
    bet: ["{amt} on the barrel! Bold as a kraken, ye are.", "Yer {amt} be safe with me. Mostly. Pirate's honor.", "Arr, a wager! The sea gods be watchin', {name}.", "{amt}? That be a fine ransom for a small duke."],
    deal: ["Cards from the brig! Mind the barnacles.", "Dealin' doubloons... er, cards. Old habits.", "Here they come, swift as a gull stealin' chips.", "Shuffle, deal, sing a shanty. That be the pirate way."],
    win: ["Ye beat old Barnacle! Take {pay} and don't tell the crew.", "Shiver me timbers, a winner! {pay} to the matey.", "Plunder fair and square. Well, square.", "Arr, yer a natural buccaneer, {name}."],
    bigwin: ["{pay}?! Ye've sacked the treasury, matey!", "That be a king's hoard! I'll need a bigger chest.", "By Davy Jones! {pay}! The parrot fainted.", "{streak} in a row! Are ye part mermaid, {name}?"],
    lose: ["The sea takes what it wants, matey. Today it wanted {amt}.", "Arr, the house be a hungry shark.", "Down to Davy Jones's locker goes yer bet.", "Chin up. I lost a whole leg once. Ye lost {amt}."],
    bust: ["Bust! Ye sailed right off the edge of the map.", "Over 21! Overboard ye go, matey!", "Too greedy, like a gull at a chip shop. Bust!", "Ye hit the reef, {name}. Bust."],
    blackjack: ["BLACKJACK! Hoist the colors, we've a legend aboard!", "Ace and a face! That be the jolliest Roger of all!", "Blackjack, matey! I'll write a shanty about ye.", "Twenty-one! Even me wooden leg be tappin'."],
    push: ["A tie! Like two ships passin' in a very boring night.", "Push. Nobody walks the plank today.", "Even keel, matey. Yer bet stays put.", "A draw. The sea be indecisive today."],
    broke: ["Broke as a shipwreck, eh? Bet small, rebuild the fleet.", "No doubloons? Every pirate starts with a rowboat.", "Empty chest, full heart. That's somethin'. Not much.", "Ye need {gap}. Start bailin' water, matey."],
    idle: ["The deck be gettin' seasick waitin', {name}.", "Hit or stand, matey, the tide waits for no one.", "I've seen faster decisions from a sunken anchor.", "{min} minutes 'til the cat collects. Arr."],
    leave: ["Fair winds, {name}! Come back with more loot.", "Off ye go. Mind the inflatable chicken.", "Farewell, matey. The barrel'll keep yer seat warm.", "Sail safe, and never trust a slot machine."],
  },
  "bj-2": {
    sit: ["Oh, hello dear. Sit down, I'll get to you after this row of purls.", "{name}! You've grown. Have you eaten? Take a mint.", "Another one. Lovely. My hip says hello.", "Sit, sweetie. I've been dealing since 1961. I am so tired."],
    bet: ["{amt}? Your grandfather bet like that. Once.", "Alright, {amt}. Don't tell your mother.", "Ooh, a big spender. I'll put it next to my mints.", "{amt} on the table. I'll pretend I didn't see it."],
    deal: ["Here we go. Slowly. My wrists are antiques.", "Dealing, dear. Don't rush Nana.", "Cards coming out. Like my patience: one at a time.", "One for you, one for me, one for my nap."],
    win: ["Good for you, dear. Buy yourself a cardigan. {pay}.", "You won! I'd clap but my hands are knitting.", "Look at you go. Nana's proud. Mildly.", "{pay}, sweetie. Put some in savings. Please."],
    bigwin: ["{pay}?! Oh my stars. Call your mother!", "{streak} wins in a row? Are you counting? Nana counts too.", "That's more than my pension, dear. Congratulations.", "Goodness. I need to sit down. I am sitting down. More, then."],
    lose: ["Oh, sweetie. Have a mint. It helps.", "There goes {amt}. Easy come, easy... no, it wasn't easy.", "The house won. The house always wins. I'm the house. Sorry.", "Don't fret. Back in my day we lost money too."],
    bust: ["Bust. You always did take one cookie too many.", "Over 21, dear. Like me, but worse.", "Oh, you went over. Should've stood. Like a gentleman.", "Bust! Ah well. Here, a butterscotch."],
    blackjack: ["Blackjack! Oh, how lovely. I'll knit you a scarf about it.", "Twenty-one, dear! That's how old I feel. Never.", "A blackjack! Nana hasn't seen one of those since the Beatles.", "Ace and a ten! Somebody's been eating their vegetables."],
    push: ["A tie, dear. Nobody wins. Like Thanksgiving.", "Push. Your money stays. So does my back pain.", "Even. Fine. Let's call it a draw and have tea.", "Same score. That's polite of you."],
    broke: ["Broke? Oh, sweetie. Here's five dollars. That's a joke. I have no money.", "Bet small, dear. Pennies make pounds.", "No money left? We had nothing in '62. Built character.", "You need {gap}, dear. Chin up. Eat something."],
    idle: ["Take your time. I'll just... rest my eyes...", "Hit or stand, dear, Nana's knees are filing complaints.", "I've finished a whole sleeve waiting, sweetie.", "{min} minutes left, dear. I'll still be here. Always here."],
    leave: ["Bye, dear. Wear a coat.", "Off you go. Call more often.", "Take a mint for the road, {name}.", "Goodbye, sweetie. I'll be here. Forever. Dealing."],
  },
  "bj-3": {
    sit: ["Welcome, {name}! Prepare to be AMAZED. Results not guaranteed.", "Ah, an audience! Sit, sit. My last one left in 1997.", "Behold! A chair! You may sit in it. That's the trick.", "The Great Mysterio sees all! Except where he left his rabbit."],
    bet: ["{amt}! Watch it vanish! ...No wait, that's the bad trick.", "Is THIS your bet? {amt}? I knew it. I'm psychic.", "Abracadabra, {amt} on the table!", "A bold wager! The spirits are... mildly interested."],
    deal: ["Pick a card! No, don't, I'm dealing them. Sorry. Habit.", "And now, the cards will appear... from the deck. Ta-da.", "Watch my hands closely! They're shaking. That's not part of it.", "Dealing! A dove was supposed to fly out. He quit."],
    win: ["You win! As I predicted! Didn't say it out loud. Still counts.", "{pay}! And for my next trick, I'll pretend I'm happy for you.", "Magic! Or math. Mostly math.", "A winner! Applause, please. Anyone? The cat?"],
    bigwin: ["{pay}?! That's real magic. Teach me.", "{streak} in a row! Are you a better magician than me? Probably.", "Behold, the vanishing house money!", "I've never pulled {pay} out of anything. Not even a hat."],
    lose: ["Your {amt} has disappeared! Finally, one of my tricks works!", "And now it's gone. Don't ask where. I genuinely don't know.", "Ta-da. That's the sound of losing. Sorry.", "The cards have spoken. They said 'no'."],
    bust: ["Bust! Your hand has been sawed in half. Over 21.", "Over! Like my career, sadly.", "Bust! Was that your card? It was. Sorry.", "Poof! Your hand exploded. Metaphorically."],
    blackjack: ["BLACKJACK! Who's the magician now?!", "Ace and a face! Was THIS your card? It was! Finally!", "Twenty-one! The rabbit would've loved this.", "Blackjack! I'll take credit, if that's alright."],
    push: ["A tie! Two identical hands! Like twins. Like my two failed shows.", "Push. Nothing happened. My specialty.", "Even! The ancient spirits shrug.", "Same total. Your money remains. Unlike my rabbit."],
    broke: ["Broke? I know the feeling. I sold my wand for rent.", "Make your money reappear! Bet small. That's the real trick.", "No coins? Check behind your ear. No? Worth a try.", "You need {gap}. I'd conjure it but I'm out of hats."],
    idle: ["Ladies and gentleman... singular... still waiting.", "While you decide, observe this coin! I dropped it.", "Is your next move hidden? Very mysterious. Please hurry.", "{min} minutes left. That I can't make disappear."],
    leave: ["Exit, stage left! Thank you, you've been an audience.", "Farewell! Like smoke! But slower.", "Tell your friends about me. Please. Anyone.", "Goodbye, {name}! I'll be here. Not by magic. By contract."],
  },
  "roulette-1": {
    sit: ["{name}! WELCOME to the wheel of POSSIBILITY! Let's GROW!", "You sat down. That's step one. Most people never sit.", "This wheel? It's a METAPHOR. For your life. Sit!", "Hey champ! {gap} to target? That's just a goal in disguise!"],
    bet: ["{amt}! I LOVE the commitment! Visualize the win!", "Betting {amt}? That's not a bet. That's a MINDSET.", "You don't place chips. You place DREAMS.", "Big energy, {name}! Manifest that number!"],
    deal: ["Spinning! Ask yourself: what would a winner do? Watch.", "The ball's rolling. Just like your MOMENTUM.", "Spin! Every rotation is a fresh start!", "Round and round! Like my seminars! $499 each!"],
    win: ["YES! That's what we call a WIN-set! {pay}!", "Look at you! The universe just said YES to {name}!", "Winner! Write that down. Journal it. Frame it.", "{pay}! I'd hug you but HR says no."],
    bigwin: ["{pay}!!! THIS IS YOUR TED TALK MOMENT!", "{streak} wins straight! That's a STREAK of GREATNESS!", "BIG WIN! I'm putting you on my book cover!", "You just 10x'd your mindset AND your wallet!"],
    lose: ["That's not a loss, that's a LESSON worth {amt}.", "Fail forward, {name}! Forward! Into the next bet!", "The wheel tested you. You'll pass next time. Maybe.", "Losses are just wins wearing a disguise. A good one."],
    broke: ["Broke? NO. You're PRE-RICH.", "Rock bottom is a SOLID FOUNDATION, champ!", "Zero dollars, infinite potential. Bet small, dream big.", "You need {gap}. I need you to BELIEVE that."],
    idle: ["Indecision is the enemy of greatness, {name}!", "The ball's waiting. Opportunity doesn't wait. Well, it is.", "Tick tock! {min} minutes of POTENTIAL left!", "Breathe in success. Breathe out hesitation. Now BET."],
    leave: ["Go get 'em, champ! Remember: you're a WINNER.", "Leaving? That's a BOLD STRATEGIC PIVOT.", "Keep that energy! And buy my audiobook!", "See you at the top, {name}!"],
  },
  "roulette-2": {
    sit: ["Good evening, {name}. I vant to take your chips.", "Velcome to my table. Please, no mirrors. Or selfies.", "Sit. I have been dealing for three hundred years. Same shirt.", "Ah, fresh blood. I mean, fresh players. Sorry."],
    bet: ["{amt}. A delicious wager. Bleh.", "Black, I hope? Black is the only color. Besides more black.", "You bet {amt}. How... mortal of you.", "The chips are placed. The night is young. I am not."],
    deal: ["The wheel spins, like a bat in the moonlight. Bleh!", "Spinning. Do not look at the shiny bit. It reflects. I hate it.", "Round it goes, like centuries passing.", "No more bets! I say this vith great drama."],
    win: ["You win {pay}. I am furious. Elegantly.", "Hmm. Victory. I shall sulk in my coffin later.", "{pay}! The night favors you, {name}.", "Winner. Do not celebrate too loudly, my ears are sensitive."],
    bigwin: ["{pay}?! You have drained the house dry! My job!", "{streak} in a row. Are you... a creature of the night too?", "Such fortune! I must lie down in some soil.", "Magnificent! I have not been this shocked since the invention of mirrors."],
    lose: ["Your {amt} is mine now. Bleh-heh-heh.", "The house feeds. As do I. Respectfully.", "Ah, the sweet taste of defeat. Not mine. Yours.", "Do not weep. Tears reflect light. I hate that."],
    broke: ["No money? Like a castle with no bats. Tragic.", "You are broke. I am undead. We all have problems.", "Bet small, mortal. Rise again, like me.", "You need {gap}. I need sunscreen. We shall both suffer."],
    idle: ["I can vait. I have eternity. You have {min} minutes.", "Hurry, mortal, the sun rises in... never, there are no windows.", "Bet, or I shall stare at you dramatically.", "The garlic fries are near. Please decide quickly."],
    leave: ["Farewell, {name}. Do not let the door reflect on you.", "Go. Return after sundown. It is always sundown in here.", "Leaving? Bleh. Fine.", "Until we meet again. And we will. I am patient."],
  },
  "poker-1": {
    sit: ["Sit down. Act natural. The ceiling has cameras. The cameras have cameras.", "{name}. If that's your real name. Pull up a chair.", "Welcome. Don't trust the chips. They're government discs.", "Psst. The cat runs this place. I have proof. It's a cat."],
    bet: ["{amt}. Bold. They'll be watching that.", "Betting {amt}? That's what Big Felt wants you to do.", "Interesting number. {amt}. Coincidence? No such thing.", "Chips in. I'm writing this down in my notebook."],
    deal: ["Dealing. The cards are marked. By the factory. By LIZARDS.", "Here's your hand. Hold it close. The pigeons can read.", "Cards out. Has anyone else noticed there are 52? Why 52?", "Dealing. Wake up, people."],
    win: ["You won {pay}. That's exactly what they want you to think.", "Winner. Spend it fast, before they track the serial numbers.", "Pot's yours, {name}. I won't ask how you knew.", "You beat the system. Or did the system let you?"],
    bigwin: ["{pay}?! They're going to notice. Wear sunglasses.", "{streak} in a row. You're onto something. Or something's onto you.", "That's a huge pot. Did the cat approve this?", "{pay}. Bury it in the backyard. That's what I do."],
    lose: ["Lost {amt}. I told you the river is rigged. Rivers are a scam.", "They got you. They get us all eventually.", "The cards betrayed you. Cards have no loyalty.", "Don't blame yourself. Blame the moon."],
    push: ["Split pot. Even the deck's afraid to pick a side.", "Tie. Suspicious. Very suspicious.", "Split it. Equal shares. Like the moon landing budget.", "A chop. The universe is hedging its bets."],
    fold: ["Folding. Smart. Don't give them your data.", "Fold. Live to bluff another day.", "Out of the hand. Off the grid. I respect it.", "You folded. Your cards go in the shredder. The shredder knows."],
    broke: ["Broke? Cash is a myth anyway. Bet small.", "No chips. Good. Harder to track you.", "They drained you. Classic Big Felt move.", "You need {gap}. I need answers. We'll both get there."],
    idle: ["Take your time. Every second, a satellite takes your photo.", "Your move. Unless they already made it for you.", "{min} minutes left. That's what the clock says. Clocks lie.", "Thinking? Don't think too loud. The walls."],
    leave: ["Go. Take the long way. Lose the tail.", "Bye, {name}. If anyone asks, we never met.", "Leaving? Check your shoes for trackers.", "Stay woke. And hydrated."],
  },
  "horses-1": {
    sit: ["AND {name} TAKES A SEAT! What a start! The crowd goes mild!", "Here comes a new punter, out of the gate and into the chair!", "Welcome to the track! Six horses, one dream, zero refunds!", "{name} enters the paddock with {money} and a wild look in the eye!"],
    bet: ["{amt} on the nose! A bold move from the outside!", "AND THE BET IS IN! {amt}! Folks, this is history! Small history!", "{name} puts down {amt}! Number four's mum would be proud!", "A wager! The odds tremble! The horses don't care!"],
    deal: ["AND THEY'RE OFF! Clean break! Except number four, who fell asleep!", "The gates fly open! Kevin is facing the wrong way!", "They're away! Hooves thundering! On a painted table!", "And it's a race! An actual race! I am so excited!"],
    win: ["AT THE LINE, it's {name}'s horse! {pay} to the winner!", "WHAT A FINISH! {name} cashes {pay}!", "Down the stretch, they come, and {name} WINS!", "Photo finish, and the photo says YOU, {name}!"],
    bigwin: ["{pay}!!! UNBELIEVABLE! I've lost my voice! I'll keep going!", "{streak} WINNERS IN A ROW! Somebody check {name} for horseshoes!", "A LONG SHOT COMES HOME! {pay}! Kevin is weeping!", "THE CROWD ERUPTS! The crowd is a cat! The cat erupts!"],
    lose: ["And {name}'s horse... stopped to eat a flower. Gone is {amt}.", "Oh, and that one's tailing off! Tough luck, {name}!", "Fading in the final furlong, and so is {amt}!", "Not today! The horse had dreams. They weren't about you."],
    broke: ["{name} is running on empty! But the race isn't over, folks!", "Broke! A real underdog story! Bet small, come from behind!", "Down to the last chip! The crowd holds its breath!", "{gap} to go and {min} minutes left! It's a nail-biter!"],
    idle: ["And {name} is... thinking! A strategic stall at the gate!", "Still no bet! The horses are filing for overtime!", "{min} minutes to post! The tension! The paint drying!", "Kevin has started a side hobby while we wait."],
    leave: ["And {name} LEAVES THE TRACK! A classy exit!", "Off they go, into the casino sunset!", "That's all from {name}! Back after these messages!", "Goodbye! Number four will miss you. She won't. She's a horse."],
  },
  "machine:slots": {
    sit: ["Hey hey, {name}! Grab a stool and get FUNKY!", "Welcome to Slot City, baby! It's always 1978 here!", "Sit down, sugar. These reels got rhythm.", "Ooh, a new groove! Let's boogie!"],
    bet: ["{amt} in the machine! That's the hustle!", "Pull that lever like it owes you money!", "Spin it, baby! Do the Disco Pull!", "Feed it {amt}! The machine loves to dance."],
    win: ["Ding ding! {pay}! Do the victory roller-skate!", "Can you dig it?! {pay}, baby!", "You won! I'm skating a lap for you!", "Groovy! The cherries love you!"],
    bigwin: ["{pay}! Stayin' aliiive! Stayin' RICH!", "{streak} in a row! You're on FIRE, sugar!", "Oh, that's a Saturday Night Fever win!", "Hot stuff! {pay}! Somebody start the mirrorball!"],
    lose: ["Aw, no match. That's the blues, baby.", "The reels said 'not tonight', sugar.", "Bummer! But the beat goes on!", "Lost {amt}. Shake it off. Literally. Shimmy."],
    jackpot: ["JACKPOT!!! I've skated into a WALL from joy!", "THREE SEVENS! Disco is NOT dead!", "JACKPOT, {name}! Somebody call the Bee Gees!", "It's raining coins, baby! Hallelujah!"],
    broke: ["Broke, sugar? Small spins, big dreams!", "Empty pockets, full heart. Bet small and boogie.", "You need {gap}. Let's dance it back, one coin at a time.", "No bread? Even disco had a comeback. Kind of."],
    idle: ["Hey sugar, the reels are getting cold!", "Pull it already, I'm losing my groove!", "{min} minutes left on the dance floor!", "Don't leave the machine hangin', baby!"],
    leave: ["Bye, baby! Keep on skatin'!", "Stay groovy, {name}!", "Disco never dies! Neither do slot debts!", "Peace, love and three cherries!"],
  },
  "machine:wheel": {
    sit: ["COME ON DOWN, {name}! You're the next contestant!", "Welcome to SPIN! THAT! WHEEL! I'm Wink! *wink*", "Our next contestant! Folks, give it up!", "Let's meet {name}! Hobbies? Gambling. Love it!"],
    bet: ["{amt} on the line! Let's SPIN! THAT! WHEEL!", "A bold wager, {amt}! Studio audience, react!", "{name} is in for {amt}! Big money! Big teeth!", "Lock it in! No take-backsies on live TV!"],
    win: ["WINNER! {pay}! Show 'em what they've won!", "Ding ding ding! {pay} for {name}!", "Congratulations! Here's {pay} and a smile! *wink*", "We have a WINNER! Commercial break!"],
    bigwin: ["{pay}! THIS IS THE BEST EPISODE EVER!", "{streak} straight! Somebody renew this show!", "{pay}! I'm crying! On camera! Unprofessional!", "Huge win! Confetti cannon, NOW!"],
    lose: ["Ohhh, so close! Consolation prize: this lovely nothing!", "Bankrupt! The saddest word in television!", "Better luck next spin, {name}! Smile for the camera!", "Aww! The audience says 'awww'!"],
    jackpot: ["JACKPOT!!! WE'RE GOING TO SYNDICATION!", "THE TOP PRIZE! {pay}! My teeth are SPARKLING!", "JACKPOT, {name}! Somebody hug me!", "THE BIG ONE! Ratings through the ROOF!"],
    broke: ["Broke? Every great contestant has a comeback story!", "Spin small, dream big, smile always!", "You need {gap}! Let's make some TV magic!", "Zero dollars! What a twist! Stay tuned!"],
    idle: ["We're live, {name}! Dead air is scary!", "The wheel is ready! Are YOU? Please be ready.", "{min} minutes left in the episode!", "Folks, our contestant is thinking! Love that!"],
    leave: ["Thanks for playing, {name}! Goodnight, everybody!", "And that's our show! *wink*", "Don't forget to tip your host!", "See you next week! Same wheel, same teeth!"],
  },
  "machine:coinflip": {
    sit: ["Ah, {name}. Sit. Let us flip, and in flipping, wonder.", "Welcome. Heads or tails? Or is it all one coin?", "To flip or not to flip. You chose to flip. Brave.", "A seeker arrives. The coin awaits. It is patient. It is metal."],
    bet: ["{amt}. A wager on the binary nature of reality.", "You bet {amt}. But who bets on you, {name}?", "A call is made. The coin is indifferent. As is the void.", "{amt} on one face. Every coin has two. Like people."],
    win: ["You win {pay}. Or did the coin lose? Same thing.", "Correct. But is anything truly correct? Yes. This.", "{pay}. The universe nods, briefly.", "Fortune smiles. It has no mouth. Yet it smiles."],
    bigwin: ["{pay}. Nietzsche never won this much.", "{streak} in a row. Is free will an illusion? Probably.", "Remarkable. The coin has chosen you, {name}.", "A great win. I shall write an essay about it."],
    lose: ["Lost {amt}. Loss is merely gain, facing away.", "The coin landed elsewhere. As we all do, eventually.", "Wrong side. Are there wrong sides? Today, yes.", "Hmm. Fate. Or physics. Same department."],
    broke: ["Broke. Socrates owned nothing and was very happy.", "You have nothing. Now you can see everything.", "Bet small. Small is just big from far away.", "You need {gap}. I need meaning. Let us both flip."],
    idle: ["Hesitation is also a choice, {name}.", "The coin grows old waiting. It's already old. Very.", "{min} minutes left. Time is a flat coin.", "Pondering? Good. Ponder faster."],
    leave: ["Go, {name}. You were never truly here.", "Farewell. Flip responsibly.", "Leaving is just arriving elsewhere.", "Goodbye. Or, heads: see you later."],
  },
  "machine:dice": {
    sit: ["Hail, brave {name}! Approach the Altar of Dice!", "A new adventurer! Thy quest: roll well.", "Sit, noble traveler. Mind thy cardboard armor. Er, mine.", "Welcome! I am Sir Rollsalot. Knighted by... myself."],
    bet: ["{amt}! A worthy tribute!", "Thou wagers {amt}! The dragons tremble!", "A gallant bet! For the realm!", "The bones are blessed! Roll, hero!"],
    win: ["VICTORY! {pay} for the brave {name}!", "Huzzah! The dice favour thee!", "A worthy roll! The kingdom is saved! Kind of.", "{pay}! I shall sing ballads of this!"],
    bigwin: ["{pay}! A LEGENDARY roll! Critical hit!", "{streak} victories! Thou art the chosen one!", "By my cardboard sword! {pay}!", "Natural twenty! In spirit! These are six-sided!"],
    lose: ["Alas! The dice betray thee!", "A critical miss. Thy {amt} is lost to the void.", "Defeat! But a knight rises again!", "The dragon took {amt}. The dragon is the house."],
    broke: ["Thy coffers are empty! A true underdog quest!", "Fear not! Even peasants become kings. Bet small.", "Thou needest {gap}. Onward, gallant pauper!", "No gold? Thy courage is thy currency. Sadly not accepted."],
    idle: ["Roll, hero! The dice grow restless!", "Dost thou fear the dice? They are small.", "{min} minutes until the dragon returns!", "My armor is getting soggy, {name}. Roll!"],
    leave: ["Farewell, brave {name}! Return victorious!", "Go forth! Mind the chicken. It is a beast.", "The altar shall await thee!", "Fare thee well! Huzzah! Etc!"],
  },
  "machine:highlow": {
    sit: ["Good evening, {name}! Today's forecast: cards!", "Welcome to the High-Low Weather Center!", "Expect scattered wins with a chance of heartbreak.", "Sit down, the pressure system's stable. For now."],
    bet: ["{amt} on the line! Barometer's rising!", "Bold forecast! I'd bring an umbrella.", "{amt}? That's a category three wager!", "Locking in your prediction. Mine were always wrong."],
    win: ["Sunny skies! {pay}!", "Forecast correct! First time in this building!", "A warm front of {pay} moves in!", "Clear skies for {name}!"],
    bigwin: ["{pay}! Record-breaking heat wave!", "{streak} in a row! A historic weather event!", "Tornado of cash! {pay}!", "Forecast: RICH. Accuracy: 100%."],
    lose: ["Cold front! {amt} blown away.", "Unexpected storm cells. Sorry, {name}.", "Precipitation of tears expected.", "I said 70% chance of winning. I lied."],
    push: ["Same card! Overcast. Nothing happens.", "A tie. Like humidity: annoying, harmless.", "Push! The weather is... weather.", "No change in pressure. Bet stays."],
    broke: ["Drought conditions! Bet small, wait for rain.", "Broke? Low pressure. Highs coming. Maybe.", "You need {gap}. Clouds clear eventually.", "Severe wallet warning in effect."],
    idle: ["Higher or lower, {name}? Like my ratings.", "Waiting... like the 6-day forecast.", "{min} minutes 'til the storm!", "Dead air! Not good for TV!"],
    leave: ["Back to you in the studio, {name}!", "Stay dry out there!", "That's the weather! Goodnight!", "Bring a jacket. Emotionally."],
  },
  "machine:plinko": {
    sit: ["Ah, {name}! Today we study gravity. And greed.", "Welcome to the lab. The pegs are my children.", "Sit. Observe. Gravity never takes a day off.", "A new test subject! I mean player!"],
    bet: ["{amt}! Mass is irrelevant to falling speed. Not to payouts.", "Drop {amt}! Newton is watching.", "Hypothesis: you'll win. Confidence: low.", "Releasing the chip! For SCIENCE!"],
    win: ["{pay}! Gravity is on your side!", "The pegs approve, {name}!", "A peer-reviewed win!", "Excellent bounce! Textbook!"],
    bigwin: ["{pay}! I must publish this!", "{streak} in a row! Gravity loves you!", "Unprecedented! Nobel committee, call me!", "{pay}! My children did well!"],
    lose: ["Lost {amt}. Gravity is cruel. Also fair.", "Bad bounce. Blame chaos theory.", "The pegs had other plans. Children, honestly.", "Entropy wins again."],
    jackpot: ["JACKPOT! The center slot! Unprecedented physics!", "THE MIDDLE! I've waited my whole career!", "JACKPOT, {name}! Rewrite the textbooks!", "Perfect trajectory! I'm weeping scientifically!"],
    broke: ["Broke? Even an apple must fall. Then rise. Bet small.", "Zero coins. A clean experiment!", "You need {gap}. Science takes time.", "Low funds. Like my research grant."],
    idle: ["The chip won't drop itself. That's physics.", "Potential energy wasted, {name}!", "{min} minutes left in the experiment!", "Drop it! My children are bored."],
    leave: ["Class dismissed, {name}!", "Remember: what goes up must come down.", "Farewell! Mind the stairs. Gravity.", "Leaving? Fine. Gravity will bring you back."],
  },
  "machine:crash": {
    sit: ["Mission Control here. Welcome aboard, {name}.", "Strap in. Our launch record is... let's not discuss it.", "Pilot {name} in the seat. Systems: questionable.", "Welcome. Please note the exits. Also, the fire."],
    bet: ["{amt} loaded into the rocket. Fuel status: hope.", "Payload {amt} confirmed. Godspeed.", "Copy that, {amt}. Initiating countdown.", "All systems... go? Sure. Go."],
    deal: ["T-minus 3, 2, 1... LIFTOFF!", "Ignition! Something is smoking! That's normal!", "We have liftoff! Cash out before it gets weird.", "Rocket's climbing! Do NOT get greedy, pilot!"],
    win: ["Cashed out! {pay}! Safe landing!", "Successful mission! {pay} recovered!", "You ejected in time, {name}! Textbook!", "Mission success! First one this week!"],
    bigwin: ["{pay}! You reached ORBIT!", "{streak} missions in a row! You're an astronaut now!", "Houston, we have a RICH person!", "Record altitude! {pay}!"],
    lose: ["We lost the rocket. And {amt}. Moment of silence.", "Rapid unscheduled disassembly. Sorry.", "That was a crash. It's in the name.", "Mission failed. We'll get 'em next time."],
    bust: ["KABOOM! You held too long, pilot!", "The rocket exploded. You were still on it. Oops.", "Crashed! Greed is not rocket fuel.", "Boom. Your {amt} is now space debris."],
    broke: ["Broke? Budget cuts. Small missions only.", "Our funding's gone too. Bet small.", "You need {gap}. Back to the launchpad.", "Zero fuel. Rebuild one rocket at a time."],
    idle: ["Pilot, respond. Pilot? Hello?", "Countdown's paused. My coffee's cold.", "{min} minutes until launch window closes!", "Mission Control is waiting, {name}."],
    leave: ["Mission over. Return to base, {name}.", "Safe travels, pilot. Avoid rockets.", "Signing off. Over and out.", "Bye! Fill out the crash report on your way."],
  },
  "machine:cups": {
    sit: ["Step right up, {name}! Totally legit game! Very legal!", "Welcome! Three cups, one ball, zero funny business!", "Sit! Watch the cups! Not my sleeves! Why my sleeves?", "Hey hey! Fresh face! I mean, valued customer!"],
    bet: ["{amt}! Great bet! Sound financial decision!", "Lock it in, {amt}! No refunds! That's normal!", "Easy money, {name}! For somebody!", "You got this. I got this. We all got this."],
    deal: ["Watch closely! Shuffle, shuffle, legit shuffle!", "Round and round! Keep your eye on the ball!", "Shufflin'! Nothing up my sleeve! Don't check!", "Cups go here, cups go there! Totally fair!"],
    win: ["Ha! You found it! Wow! {pay}! I'm... so happy.", "You win! Ugh. I mean YAY!", "Sharp eyes, {name}! Too sharp!", "{pay}! Don't tell the other cups."],
    bigwin: ["{pay}?! Are you a cop? You're a cop.", "{streak} in a row! That's illegal! In a fun way!", "You're cleaning me out! Totally legit though!", "{pay}! My cups are retiring!"],
    lose: ["Ooh, wrong cup! Happens to everyone! Ninety percent!", "Ball was under the other one! Wild!", "Unlucky! Not rigged! Unlucky!", "So close! The ball just... moves. Naturally."],
    broke: ["Broke? Hey, me too! Bet small, friend!", "No money? I take IOUs! I don't. But I'd like to.", "You need {gap}. I need a lawyer. Let's both win.", "Empty pockets! Classic! Try again small!"],
    idle: ["Pick a cup, any cup! Before the cops- I mean, soon!", "Clock's ticking, {name}! {min} minutes!", "Point at one! Any one! Make my day!", "Cups are getting dizzy just sitting here."],
    leave: ["Bye! Tell your friends! Not the police!", "See ya, {name}! Totally legit, remember!", "Come back! I'll have new cups!", "Leaving? Check your wallet. Kidding! Mostly."],
  },
};

const fmt = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");

function fill(t: string, c: ReactCtx): string | null {
  let missing = false;
  const out = t.replace(/\{(\w+)\}/g, (_, k: string) => {
    switch (k) {
      case "name": return c.playerName;
      case "money": return fmt(c.money);
      case "target": return fmt(c.target);
      case "gap": return fmt(Math.max(0, c.target - c.money));
      case "min": return String(Math.max(0, Math.ceil(c.timeLeftS / 60)));
      case "amt": if (c.amount == null) missing = true; return fmt(c.amount ?? 0);
      case "pay": if (c.payout == null) missing = true; return fmt(c.payout ?? 0);
      case "streak": if (c.streak == null || c.streak < 2) missing = true; return String(c.streak ?? 0);
      default: return k;
    }
  });
  return missing ? null : out;
}

/** The DEALERS key for a table: its own dealer, else the attendant for its machine game. */
export function dealerKey(tableId: string, game: string): string | null {
  if (DEALERS[tableId]) return tableId;
  const g = game || tableId.replace(/-\d+$/, "");
  return DEALERS[`machine:${g}`] ? `machine:${g}` : null;
}
export const dealerFor = (tableId: string, game: string): Dealer | null => {
  const k = dealerKey(tableId, game);
  return k ? DEALERS[k] : null;
};
/** All line templates for a dealer key (for tests and tooling). */
export const dealerLines = (key: string): Lines => LINES[key] ?? {};

const last = new Map<string, string>();

/** A line for this table's dealer reacting to the event, or null if it doesn't apply. Never repeats the previous line at that table. */
export function dealerReact(tableId: string, game: string, event: DealerEvent, ctx: ReactCtx): string | null {
  const key = dealerKey(tableId, game);
  const pool = key ? LINES[key]?.[event] : undefined;
  if (!pool?.length) return null;
  const options = pool.map((t) => fill(t, ctx)).filter((s): s is string => !!s);
  if (!options.length) return null;
  const prev = last.get(tableId);
  const fresh = options.filter((s) => s !== prev);
  const pickFrom = fresh.length ? fresh : options;
  const line = pickFrom[Math.floor(Math.random() * pickFrom.length)];
  last.set(tableId, line);
  return line;
}
