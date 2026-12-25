# Miu Arena

A TikTok LIVE quiz game where four AI cats represent four teams; viewers join a team through comments, answer questions, and their team's results grow the cat across streams.

## Language

### Cats and teams

**Cat**:
One of the four persistent AI characters, carrying cat EXP, level and outfit across every session.
_Avoid_: Mascot, avatar

**Team**:
The group of players backing one cat during a single session, identified by that cat's id (1–4).
_Avoid_: Cat (when meaning the group), squad, house

**Cat clip**:
A pre-made, silent video of one cat performing one state, starting and ending on the same neutral pose: idle, dance, sad or a care action loop in one outfit, and the level-up clip plays once in any outfit.
_Avoid_: Animation, video, sprite

**Outfit**:
A complete look of one cat (clothes and accessories drawn into its cat clips) that the cat unlocks for good by reaching a level; it is always worked out from the level, never stored, and gifts never change it.
_Avoid_: Costume, skin, accessory (as a separate piece)

**Placeholder clip**:
A generated stand-in cat clip (a coloured circle with the state written on it) used until the real AI cat clip for that cat, outfit and state exists.
_Avoid_: Dummy clip, mock clip

### Overlay

**Stage**:
The 1080×1920 overlay that viewers see on the stream, with its own background; it only renders what core sends.
_Avoid_: Screen, scene, canvas

**Safe area**:
The part of the stage that TikTok's own interface (host info, side buttons, comment area) does not cover; everything viewers must read stays inside it. Decorative background effects (a room event's effect) cover the whole stage, outside it too.
_Avoid_: Safe zone, visible area

**Cat tile**:
The fixed box on the stage where one cat's clip plays next to its team's details (name, level, cat EXP progress, team size, answers and round score); nothing is drawn over it except a prop inside the clip.
_Avoid_: Cat card, cat slot, cat panel

**Content zone**:
The single area of the stage, above the cat tiles, that shows whatever the session is doing right now (joining instructions, the question, the leaderboard, the summary, the head keepers) with the toasts along its bottom edge.
_Avoid_: Main panel, center area

**Toast**:
A short one-line notice to viewers (a team join, a follow, a gift, a `!diem` reply, a reminder to join, a level-up) that shows for a few seconds and then disappears. A few at most wait for a free slot; when too many wait, the oldest waiting gift or follow toast is dropped.
_Avoid_: Notification, popup, alert

### People

**Host**:
The channel owner who runs the game from the admin panel and watches over it for the whole session.
_Avoid_: Streamer, admin (for the person), operator

**Viewer**:
Anyone watching the live stream, whether or not they play.
_Avoid_: User, audience member

**Player**:
A viewer the game knows by their TikTok user id because they joined a team; an answer from a viewer without a team only earns a reminder.
_Avoid_: User, member

**Team member**:
A player who belongs to a team in the current session.
_Avoid_: Member (alone)

**Active team member**:
A team member who made an ordinary chat comment or team command recently enough to count as still watching (answer attempts and fill-in guesses don't count), or who answered correctly this round; the denominator of a team's round score. A player counts for at most one team per round: a correct answerer counts only for the team they answered for, even after switching teams.
_Avoid_: Active member, online member

**Room join**:
A viewer entering the live room, as reported by TikTok; it does not make them a player or a team member.
_Avoid_: Member event, join (alone)

### Time

**Session**:
One play-through of the game, started and ended by the host in the admin panel; a dropped TikTok connection or a restarted stream does not end it.
_Avoid_: Stream, live, broadcast

**Checkpoint**:
A write of a running session's progress (rounds, answers, team memberships, round scores) to the database every few rounds and at End; a crash loses only the rounds since the last one.
_Avoid_: Autosave, snapshot (that is the `state.snapshot` sent to clients)

**Unfinished session**:
A session core finds on startup that the host never ended; the host resumes it from its last checkpoint or ends it there.
_Avoid_: Crashed session, orphan session

**Stream end**:
TikTok reporting that the live stream itself has stopped; it never ends a session, it only warns the host to press End.
_Avoid_: Disconnect (a dropped bridge connection is not a stream end)

**Question**:
An approved item in the question bank, reusable across sessions.
_Avoid_: Quiz, round (when meaning the item)

**Round**:
One use of a question within a session, running from question through reveal and celebration to intermission.
_Avoid_: Question (when meaning the play cycle), turn

**Answer window**:
The part of a round during which players' answers are accepted.
_Avoid_: Countdown, timer

### Scoring and progression

**Points**:
What a single player earns in a round for a correct answer, including any speed bonus; "points" always belong to a player.
_Avoid_: Score (for a player)

**Round score**:
A team's result for one round, derived from its players' points and adjusted for team size and comeback; "score" always belongs to a team.
_Avoid_: Team points

**Session score**:
The sum of a team's round scores within one session.
_Avoid_: Total points

**Speed bonus**:
Extra points for the fastest correct answers in a round, ranked across the whole room.
_Avoid_: Fast bonus, time bonus

**Comeback multiplier**:
The boost applied to the round score of the team or teams in last place going into a round.
_Avoid_: Underdog bonus, handicap

**Round winner**:
The team with the highest round score in a round; a round where nobody answers correctly has none.
_Avoid_: Round champion

**Session winner**:
The team or teams with the highest session score when the session ends, earning the cat a bonus on its EXP.
_Avoid_: Champion, MVP team

**Cat EXP**:
A cat's lifetime experience, grown only by its team's session score when the session ends (never by gifts); it drives the cat's level.
_Avoid_: XP, cat points

**Level-up**:
The moment a cat's EXP crosses the next level threshold; at some levels it unlocks a new outfit.
_Avoid_: Upgrade, rank up

**Player EXP**:
A player's lifetime experience, grown by the points they earned in each session; it ranks players on the weekly leaderboard.
_Avoid_: XP, player score

**Head keeper**:
The player with the most correct answers for one team in the current week, shown to viewers as "Sen chính"; gifts never count towards it.
_Avoid_: Top fan, MVP, top gifter

### Gifts

**Gift**:
A TikTok gift a viewer sends during the live; it never changes points, cat EXP or player EXP, only what a cat does.
_Avoid_: Donation, present

**Gift streak**:
A run of the same gift sent back to back by one viewer, handled once when it ends.
_Avoid_: Combo, combo gift

**Item**:
What a gift turns into for the giver's cat: something to eat, something to play with, or a grooming, each with a tier from 1 to 4, or a room event, which has none.
_Avoid_: Reward, prop (the prop is only its picture)

**Care action**:
A short cat clip the cat plays when it receives an item (eating, playing or grooming), one at a time per cat, with the item's prop shown while it plays.
_Avoid_: Animation, reaction

**Prop**:
The picture of the item a care action is for, shown in a corner of the cat's clip while the action plays; never drawn over the cat tile's details.
_Avoid_: Icon, sticker, item (the item is what the gift became)

**Room event**:
An item from a very large gift that makes all four cats dance together while its effect (falling fish, confetti, disco lights) plays behind everything viewers read, with a sound.
_Avoid_: Global event, party
