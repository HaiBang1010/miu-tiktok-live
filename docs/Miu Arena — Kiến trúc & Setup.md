# Miu Arena — Kiến trúc & Setup

Dec 3, 2026 · @Bằng Trần

## 1. Tổng quan

Miu Arena là game livestream TikTok chạy trên máy Mac cá nhân: 4 chú mèo AI đại diện 4 đội, người xem comment để vào đội và trả lời câu hỏi, tặng quà để chăm mèo của đội mình (cho ăn, cho chơi, chải lông), điểm tích lũy thành EXP để mèo lên cấp và mặc trang phục mới. Dự án chỉ phục vụ kênh của bạn, không bán, nên mọi thứ chạy local, chưa cần server.

**Mục tiêu bản đầu (MVP):**

- Đọc comment, quà, like, follow từ live theo thời gian thực.
- Chạy vòng quiz 4 đội, chấm điểm, cho mèo đội thắng nhảy.
- Quà thành vật phẩm chăm mèo: mèo của đội người tặng ăn, chơi hoặc được chải lông, overlay cảm ơn người tặng bằng một dòng chữ.
- Bảng xếp hạng đội + người chơi, EXP và level lưu qua các buổi live; mèo mặc trang phục mới khi lên cấp.
- Overlay đẹp, đưa vào TikTok LIVE Studio (hoặc OBS) bằng Browser Source.

**Nguyên tắc giữ game dễ hiểu (chốt 24/12/2026):** người xem chỉ cần hiểu 3 việc: comment để vào đội, trả lời câu hỏi, tặng quà thì mèo được chăm. Tính năng mới không thêm chỉ số, lệnh comment hay bảng xếp hạng mới cho người xem phải theo dõi; nếu thêm, nó chỉ làm những thứ đang có đẹp hơn (hình, hiệu ứng) hoặc dùng lại dữ liệu đã có trên màn hình đã có. Vì nguyên tắc này, thanh No/Vui/Sạch, like thành vuốt ve, sổ thực đơn (`!thucdon`) và bảng "Đại gia của mèo" đã bị bỏ khỏi thiết kế.

**Nguyên tắc tuân thủ TikTok (bắt buộc khi thiết kế):**

- Không lên hình, không nói: mọi thông tin (câu hỏi, đáp án, tên người tặng quà) hiện bằng chữ và hiệu ứng trên overlay. Không dùng giọng AI/TTS đọc thay.
- Bạn vẫn trông máy qua `miu-admin` suốt buổi live (xử lý lỗi, chặn spam, bấm End), không treo máy rồi bỏ đi. Live không người lên hình có rủi ro bị xếp chất lượng thấp, xem bảng rủi ro ở mục 9.
- Không xin quà kiểu lặp lại máy móc; không đổi quà lấy tiền, voucher hay hiện vật.
- Mèo tự tạo (không lấy clip người khác), nhạc có license, gắn nhãn "Mèo do AI tạo" trên overlay.
- Chỉ đọc dữ liệu live, không tự động gửi comment bằng session đăng nhập.
- Live trên acc phụ khi đủ điều kiện theo đúng điều kiện TikTok hiển thị cho acc đó (tùy khu vực: có nơi 50 follow + acc từ 30 ngày, có nơi 1.000 follow; 18+ để nhận quà), không gắn giỏ hàng lên acc này.

**Tên mã các phần:** `miu-bridge` (đọc live), `miu-core` (game engine), `miu-stage` (overlay), `miu-admin` (bảng điều khiển), `miu-studio` (công cụ tạo clip mèo).

## 2. Luật chơi

Mỗi phiên là một chuỗi vòng câu hỏi 30–45 giây; đội thắng vòng cho mèo nhảy, điểm cả phiên đổi thành EXP lúc kết thúc. Thuật ngữ tiếng Anh dùng trong code (Session, Round, Points, Round score…) định nghĩa trong `GLOSSARY.md`.

**Phiên (Session):** bắt đầu khi bạn bấm Start và chỉ kết thúc khi bạn bấm End trong admin. Mất kết nối bridge hay phải Go LIVE lại không kết thúc phiên. Xem mục 5 về cách xử lý khi live dừng hoặc máy crash.

**Lệnh comment:**

| Comment | Tác dụng | Ghi chú |
| --- | --- | --- |
| `1` `2` `3` `4` | Vào đội tương ứng | Được đổi đội tối đa 1 lần mỗi phiên |
| `A` `B` `C` `D` | Trả lời câu trắc nghiệm đang mở | Comment phải đúng một chữ A–D (hoa hay thường đều được); comment khác là chat thường. Chỉ tính lần trả lời đầu tiên mỗi câu |
| Chữ, với câu tự điền | Trả lời câu tự điền đang mở | Mỗi người đoán tối đa 3 lần, lần đúng đầu tiên được tính, đoán sai không bị trừ. Câu tự điền không được có đáp án là số, để không trùng lệnh vào đội |
| `!diem` | Overlay hiện vài giây: tên đội, điểm trong phiên hiện tại và hạng của người đó trong đội (vd "Lan · Đội Miu Cam · 45 điểm · hạng 3") | Giới hạn 1 lần/30 giây/người. Không hiện EXP cá nhân |

**Vào đội:**

- Không giới hạn số người mỗi đội; overlay luôn hiện số thành viên từng đội để người mới tự chọn. Cân bằng đội đông/đội ít nhờ cách tính điểm bên dưới, không chặn người vào.
- Người đến sau vào đội được bất cứ lúc nào trừ lúc tổng kết (`summary`). Chỉ tính điểm từ câu trả lời sau khi vào đội, không bù điểm các vòng đã qua. Vào đội khi câu hỏi đang mở thì vẫn trả lời được câu đó.
- Điểm của một câu trả lời thuộc về đội của người đó **tại lúc trả lời**; đổi đội sau đó không chuyển điểm sang đội mới.

**Một vòng câu hỏi:**

1. Hiện câu hỏi + 4 lựa chọn A–D (hoặc câu tự điền), đếm ngược 20 giây. Câu hỏi hiện chữ lớn kèm âm báo bắt đầu.
2. Nhận đáp án từ comment của người đã có đội. Người chưa có đội mà trả lời thì câu đó không được tính (không cộng điểm, không tự xếp đội); overlay hiện một dòng chữ nhắc người đó comment `1`–`4` để vào đội. Chống ngập chữ: mỗi người được nhắc tối đa 1 lần mỗi phiên, và mỗi vòng overlay hiện tối đa 1 dòng nhắc gộp tên (vd "Lan, Minh và 12 bạn khác: comment 1–4 để vào đội nhé").
3. Hết giờ: khóa đáp án, hiện đáp án đúng, cộng điểm.
4. Mèo đội thắng vòng nhảy 5–8 giây; ba đội còn lại diễn trạng thái buồn hoặc idle. Nếu không ai trả lời đúng thì vòng đó không có đội thắng: bỏ bước ăn mừng, cả 4 mèo idle (không buồn), overlay vẫn hiện đáp án đúng.
5. Nghỉ 10–15 giây (overlay hiện bảng xếp hạng), rồi sang câu tiếp.

**Tính điểm (chống đội đông thắng mãi):**

- Mỗi người trả lời đúng: 10 điểm cá nhân.
- Thưởng tốc độ: 3 người đúng nhanh nhất cả phòng được thêm 5/3/2. "Nhanh nhất" xếp theo thứ tự core nhận được comment, không theo timestamp của TikTok (để không phụ thuộc thư viện đọc live).
- Điểm đội của vòng = tổng điểm cá nhân đúng ÷ √(số thành viên đội đang hoạt động). Căn bậc hai giúp đội đông vẫn có lợi một chút nhưng không áp đảo.
- **Thành viên đang hoạt động** = thành viên của đội có chat thường hoặc gõ lệnh vào đội (`1`–`4`) trong 3 phút gần nhất (số phút đặt trong `config/game.json`); comment trả lời (chữ cái A–D, lượt đoán điền từ) không tính. Người trả lời đúng trong vòng luôn được tính là đang hoạt động cho đội mà họ trả lời. Mỗi người chỉ được tính cho tối đa một đội trong một vòng: ai đã trả lời đúng thì chỉ tính cho đội họ trả lời, kể cả khi đổi đội sau đó trong cùng vòng. Người đã rời live không kéo điểm đội xuống, và trả lời sai cũng không làm giảm điểm đội.
- Lội ngược dòng: mọi đội đang cùng thấp nhất theo điểm phiên **trước** vòng này được nhân 1,2 điểm vòng. Không áp dụng khi cả 4 đội bằng điểm (vd ở vòng đầu).
- Hòa vòng: đội có người trả lời đúng sớm nhất thắng.
- Đội thắng phiên = đội có tổng điểm phiên cao nhất lúc End. Hòa thì đội thắng nhiều vòng hơn thắng; vẫn hòa thì các đội đó cùng là đội thắng phiên.
- Phiên mà không đội nào ghi điểm (cả 4 đội 0 điểm) thì không có đội thắng phiên.

**Quà = vật phẩm chăm mèo (không cộng điểm):**

Mỗi món quà biến thành một vật phẩm cho mèo của đội người tặng. Quà chỉ đổi việc mèo đang làm trên overlay, không bao giờ đổi điểm, EXP của mèo, EXP cá nhân hay trang phục, để game vẫn công bằng cho người không tặng.

| Nhóm (`category`) | Vật phẩm theo bậc 1 → 4 | Mèo làm gì | Thêm trên overlay |
| --- | --- | --- | --- |
| Đồ ăn (`food`) | Hạt khô → pate → cá hồi → mâm hải sản | Phát clip ăn (`eat`) | Ảnh đạo cụ của món ở góc khung clip (mục 6) |
| Đồ chơi (`toy`) | Cuộn len → cần câu lông → hộp carton → tháp cào móng | Phát clip chơi (`play`) | Ảnh đạo cụ của món ở góc khung clip |
| Chăm sóc (`grooming`) | Vuốt ve → chải lông → tắm bọt → spa | Phát clip chải lông (`groom`) | Ảnh đạo cụ của món ở góc khung clip; hiệu ứng lấp lánh vẽ sẵn trong clip `groom` (mục 7), stage không vẽ thêm |
| Sự kiện cả phòng (`roomEvent`, không có bậc) | "Mưa cá", "Tiệc buffet", "Disco" | Cả 4 mèo cùng nhảy (chưa có clip riêng) | Không có ảnh đạo cụ; hiệu ứng trên nền sân khấu (cá rơi, pháo giấy kèm đồ ăn, đèn disco) và SFX `roomEvent`, không bao giờ che ô mèo hay chữ (mục 6) |

Vật phẩm (mã, nhóm, bậc, tên tiếng Việt hiện cho người xem; với sự kiện cả phòng thêm kiểu hiệu ứng `effect`: `fishRain`, `buffet` hoặc `disco`) nằm trong `config/items.json`; mỗi nhóm đồ ăn, đồ chơi, chăm sóc có đúng một món cho mỗi bậc 1–4, và có ít nhất một sự kiện cả phòng. Quà không cho trang phục: trang phục chỉ đến từ lên cấp (xem phần EXP bên dưới).

**Quà thành vật phẩm nào (`config/gifts.json`):** core chỉ xử lý quà khi streak đã kết thúc (`streakEnded`), mỗi streak tính một lần. Tổng kim cương của streak = kim cương mỗi quà × số lần lặp (`diamonds × repeatCount`).

1. Tổng từ `roomEventMinDiamonds` (3.000) trở lên: sự kiện cả phòng, lần lượt xoay vòng theo thứ tự trong `config/items.json` (Mưa cá → Tiệc buffet → Disco), đếm từ lúc core khởi động. Kể cả quà đã biết có món riêng, streak đủ lớn vẫn thành sự kiện cả phòng.
2. Dưới ngưỡng đó, quà đã biết (`knownGifts`: mã quà TikTok → mã vật phẩm) cho đúng món đã cấu hình.
3. Quà lạ (mã không có trong `knownGifts`) thành vật phẩm nhóm `unknownGiftCategory` (đồ ăn) ở bậc theo tổng kim cương (`tierBands`): 1–9 bậc 1, 10–99 bậc 2, 100–499 bậc 3, 500–2.999 bậc 4. Tổng dưới 1 (vd quà 0 kim cương từ admin) tính là bậc 1.

Khi nạp config, `zod` kiểm: mã quà đã biết không trùng và trỏ tới vật phẩm có thật, các bậc kim cương liền nhau (bậc sau bắt đầu ngay sau bậc trước), bậc cuối kết thúc ngay dưới ngưỡng sự kiện cả phòng. Danh sách quà đã biết hiện là **đoán**: mã quà, tên và giá kim cương chưa đối chiếu với live thật; kiểm lại bằng một bản ghi live (mục 5) trước khi tin vào nó.

**Người tặng chưa có đội:** quà vẫn được lưu và cảm ơn, kèm câu nhắc "Comment 1–4 để vào đội nhé"; không mèo nào nhận vật phẩm. Đội của người tặng là đội họ đang ở lúc streak kết thúc.

**Quà ở mọi trạng thái:** quà được xử lý ở mọi trạng thái của phiên, kể cả khi chưa có phiên (`idle`) và lúc tổng kết (`summary`). Trong `summary` quà vẫn được lưu và cảm ơn ngay, còn hành động chăm chờ tới khi phiên về `idle`.

**Hàng đợi hành động chăm (`care` trong `config/game.json`):**

- Mỗi mèo có hàng đợi riêng và làm từng hành động một. Mỗi hành động phát clip của nhóm vật phẩm trong `care.actionSeconds` (4 giây), rồi mèo sang hành động tiếp theo hoặc về trạng thái của game.
- Mỗi mèo chờ tối đa `care.maxQueuedActions` (5) hành động, không tính hành động đang phát. Hàng đợi đầy: quà vẫn được lưu và cảm ơn nhưng không thêm hành động.
- Sự kiện cả phòng đi trước mọi hành động đang chờ và không bao giờ bị từ chối vì hàng đợi đầy. Nó chờ từng mèo làm xong hành động đang phát, rồi cả 4 mèo cùng nhảy trong `care.actionSeconds`.
- Các khoảnh khắc của game được ưu tiên: lúc ăn mừng (`celebrate`) và lúc tổng kết (`summary`, gồm clip lên cấp) không phát hành động chăm nào. Hành động đang phát bị cắt thì quay lại đầu hàng đợi và phát lại đủ thời gian sau đó; hàng đợi chạy tiếp khi vào `intermission` hoặc về `idle`.
- Hành động chăm phát trong `lobby`, `answering`, `reveal`, `intermission`, `idle` và cả khi đang tạm dừng.

**Dòng cảm ơn:** mỗi quà hiện một toast ngay lúc core xử lý quà (không đợi tới lượt hành động), theo mẫu như đang chăm mèo thật ("Miu Cam được ăn cá hồi của bạn X"). Mỗi loại có nhiều mẫu câu xoay vòng (`gift` trong `packages/shared/src/i18n/vi.ts`: 3 mẫu cho mỗi nhóm đồ ăn, đồ chơi, chăm sóc; 2 mẫu cho sự kiện cả phòng; 2 mẫu cảm ơn người chưa có đội). Không mẫu nào xin quà. Tên người tặng không hiện trên ô mèo.

**Không có thanh nhu cầu (bỏ ngày 24/12/2026):** ý tưởng ban đầu cho mỗi mèo 3 thanh No, Vui, Sạch tự giảm khi đang live, thanh thấp thì mèo ủ rũ, và like thành "vuốt ve" cộng vào thanh Vui. Đã bỏ cả phần này vì người xem phải theo dõi quá nhiều thứ cùng lúc: quà chỉ làm mèo phát hành động chăm (ở trên), không để lại chỉ số nào trên mèo. Like không làm gì trong game: TikTok đã tự hiện tim bay trên màn hình, game không thêm gì nữa.

**"Sen chính":**

- "Sen chính" của mỗi mèo là người chơi có nhiều câu trả lời đúng nhất cho đội của mèo đó trong tuần. Không dính tới quà, nên ai chơi chăm cho mèo của mình cũng giành được. Hòa thì người đạt số câu đó sớm hơn thắng. Câu đúng chỉ tính cho đội mà người đó trả lời lúc ấy: ai đổi đội giữa tuần thì câu đúng cho mỗi đội tính riêng cho đội đó. Câu tự điền tính một lần mỗi người (lần đoán đúng đầu tiên), như khi chấm điểm.
- Tuần bắt đầu thứ Hai 00:00 giờ Việt Nam (`progression.weeklyResetUtcOffsetHours` = 7), cùng mốc với bảng xếp hạng tuần, nhưng mỗi câu đúng tính vào tuần của **lúc trả lời** (giờ mở vòng + `latency_ms`), không theo tuần phiên bắt đầu như EXP cá nhân: phiên kéo dài qua 00:00 thứ Hai thì các câu đúng sau mốc đó đã tính cho tuần mới.
- Dữ liệu lấy từ các câu đúng đã lưu trong bảng `answers` (bỏ vòng `discarded`, mục 5), tên lấy từ bảng `players` (nickname mới nhất), qua bộ lọc từ cấm như mọi nickname; trên overlay nickname dài hơn 16 ký tự bị cắt như toast. Core tính lại "Sen chính" mỗi khi phiên vào `idle`, `lobby` hoặc `summary` và gửi `headKeepers.updated` (mục 5). Lúc vào `summary`, bấm End đã lưu phiên vừa xong, nên trang "Sen chính" của màn tổng kết đã tính cả các câu đúng của phiên đó.
- Chỉ hiện ở vùng nội dung, không hiện trên ô mèo. Màn chờ (`idle`, `lobby`) luân phiên 2 trang, mỗi trang `content.pageSeconds` (8 giây, `config/stage.json`): hướng dẫn vào đội, rồi "Sen chính tuần này". Màn tổng kết (`summary`) cũng 2 trang: kết quả phiên, rồi "Sen chính tuần này". Mỗi lần trạng thái phiên đổi, overlay bắt đầu lại từ trang đầu (hướng dẫn hoặc kết quả); overlay vừa mở hay tải lại cũng bắt đầu từ trang đầu. Khi tạm dừng, vùng nội dung hiện "Tạm dừng" thay cho cả hai trang. Màn tổng kết không còn chỗ cho thêm dòng nào, nên phải chia trang.
- Mỗi mèo một dòng 38px dưới tiêu đề 44px "Sen chính tuần này": "Miu Cam · Lan · 23 câu đúng"; mèo chưa có ai trả lời đúng trong tuần: "Miu Cam · chưa có" (chữ ở `headKeeper` trong `packages/shared/src/i18n/vi.ts`).
- Không còn danh hiệu hay bộ sưu tập nào khác: sổ thực đơn (`!thucdon`) và bảng "Đại gia của mèo" đã bỏ.

**Giữ số clip trong tầm tay:** chỉ làm ba clip hành động chung (ăn, chơi, chải lông) và chỉ cho trang phục mặc định; trang phục khác mượn clip đó. Món cụ thể (hạt, cá hồi, cuộn len…) là ảnh đạo cụ PNG hiện ở góc khung clip trong lúc mèo làm hành động chăm (mục 6), nên đổi món chỉ cần sửa `config/items.json` và thêm ảnh, không phải tạo lại video.

**EXP và cấp độ (lưu vĩnh viễn):**

- Kết thúc phiên: EXP của mỗi mèo += tổng điểm đội trong phiên; đội thắng phiên thêm 20% (khi hòa, mọi đội thắng phiên đều được thêm 20%).
- Ngưỡng lên cấp n = `levelBase` × n^`levelExponent` = 70 × n^1,55 EXP (`progression` trong `config/game.json`), làm tròn lên: cấp 2 từ 205 EXP, cấp 4 từ 601, cấp 7 từ 1.429. Cấp 1 bắt đầu từ 0.
- Nhịp lên cấp: ước tính từ các lần chạy thử bằng mock, mỗi buổi mèo nhận khoảng 200 EXP, nên mèo lên cấp 2 sau khoảng 1 buổi, cấp 4 sau khoảng 3 buổi, cấp 7 sau khoảng 7 buổi. Chỉnh `levelBase` và `levelExponent` sau vài buổi live thật.
- Core tính lại cấp từ EXP mỗi lần khởi động, nên đổi công thức không làm sai cấp đã lưu; EXP không bao giờ bị đổi.
- **Trang phục theo cấp:** mỗi mèo mở khóa vĩnh viễn một trang phục mới ở cấp 2, 4 và 7 (`unlockLevel` trong manifest, mục 7) và luôn mặc trang phục cao nhất mà cấp của nó đã mở. Trang phục tính ra từ EXP nên giữ nguyên qua các buổi live mà không cần lưu gì thêm. Muốn thêm trang phục cho cấp cao hơn chỉ cần thêm một dòng manifest và clip, không sửa code. Phụ kiện vẽ luôn trong clip của trang phục; viền ô mèo đổi theo trang phục (mục 6). Quà không bao giờ đổi trang phục.
- Lên cấp lúc End mà mở khóa trang phục: mèo phát clip lên cấp trong trang phục cũ, hết clip mới hiện trang phục mới; toast "Miu Cam lên cấp 4, mặc đồ mới!" (lên cấp không mở trang phục: "Miu Cam lên cấp 3!"). Hàng của mèo trên màn tổng kết đã có tên mèo nên cột lên cấp chỉ ghi ngắn: "Cấp 4 · đồ mới!" khi mở khóa trang phục, còn không thì "Lên cấp 3!".
- Các phần thưởng cấp khác trong ý tưởng ban đầu (điệu nhảy mới, hiệu ứng ăn mừng) chưa làm.
- Người chơi cũng có EXP cá nhân để xếp hạng tuần: kết thúc phiên, EXP của mỗi người += tổng điểm cá nhân họ kiếm được trong phiên. Quà và like không cộng vào EXP cá nhân.
- Bảng tuần reset vào thứ Hai 00:00 giờ Việt Nam (UTC+7), không theo giờ máy. Phiên kéo dài qua mốc này thì toàn bộ điểm của phiên tính cho tuần mà phiên bắt đầu.

**Ngân hàng câu hỏi:** AI sinh sẵn theo chủ đề (kiến thức chung, động vật, Việt Nam, đố vui), bạn duyệt rồi nạp vào DB. Không gọi AI trong lúc live. Lúc nạp câu hỏi, core từ chối câu có đề dài quá `questions.maxPromptLength` (75 ký tự) trong `config/game.json` và báo id câu đó, vì câu dài hơn không vừa 3 dòng ở cỡ chữ nhỏ nhất trên overlay (xem mục 6). Lỗi hiện ngay khi nạp ngân hàng câu hỏi chứ không phải giữa buổi live.

**Chọn câu tiếp theo:** chọn ngẫu nhiên trong các câu đã duyệt và chưa dùng trong 7 ngày qua; không lặp chủ đề hai vòng liên tiếp nếu còn chủ đề khác. Nếu hết câu thì lấy câu lâu chưa dùng nhất và admin hiện cảnh báo. Bản đầu chưa xét độ khó.

## 3. Kiến trúc tổng thể

Tất cả chạy trên Mac: dữ liệu đi một vòng từ TikTok LIVE vào miu-bridge, qua miu-core, ra overlay, rồi LIVE Studio phát ngược lên TikTok.

&#91;embedded content: Kiến trúc Miu Arena · 8 thành phần, 1 vòng lặp live\]

Ba quyết định thiết kế chính:

- **Bridge là adapter tách rời.** Thư viện đọc live không chính thức nên có lúc hỏng; đổi adapter (thật, mock, hoặc bản Python) không đụng tới game.
- **Core là nguồn sự thật duy nhất.** Overlay chỉ nhận lệnh và vẽ; tắt mở lại overlay giữa live sẽ nhận `state.snapshot` và hiện đúng ngay.
- **AI chỉ dùng offline.** Câu hỏi và clip mèo được tạo, duyệt trước bằng miu-studio; trong lúc live không gọi API AI nào, nên không có độ trễ hay chi phí phát sinh.

## 4. Tech stack và cấu trúc thư mục

Toàn bộ dùng TypeScript trong một monorepo pnpm, chạy bằng một lệnh `pnpm dev` trên Mac.

| Phần | Công nghệ | Vì sao chọn |
| --- | --- | --- |
| Runtime | Node.js 22 LTS + TypeScript, `tsx` để chạy dev | Một ngôn ngữ cho cả backend và overlay |
| Đọc live (`miu-bridge`) | `tiktok-live-connector` 2.6.0 (npm, ghim đúng phiên bản, giấy phép AGPL-3.0) | Thư viện phổ biến nhất, có sự kiện chat, gift, like, follow, member; chỉ đọc, không cần đăng nhập |
| Game engine (`miu-core`) | Fastify + `ws` (WebSocket), `xstate` cho state machine, `zod` để kiểm dữ liệu | Logic rõ ràng, dễ test |
| Lưu trữ | SQLite qua `better-sqlite3` + `drizzle-orm` | Một file `.db`, không cần cài server |
| Overlay (`miu-stage`) | Vite + React, `zustand` cho state; clip mèo phát bằng thẻ `<video>` DOM; PixiJS 8 (WebGL) vẽ ảnh đạo cụ trên khung clip mèo và hiệu ứng sự kiện cả phòng trên nền sân khấu | Đơn giản, mượt, đổi nền hoặc bỏ nền được |
| Admin (`miu-admin`) | Vite + React + Tailwind | Điều khiển game, xem trạng thái bridge, giả lập người xem (vào đội, trả lời), comment, quà và "Mưa quà", xem log |
| Clip mèo | WebM VP9, bản đầu giữ nền màu đội (alpha khi chuyển sang nền trong suốt), `ffmpeg` để chuyển đổi | Ghép 4 mèo lên một sân khấu |
| Kiểm thử | Vitest | Test luật chấm điểm, EXP |
| Phát live | TikTok LIVE Studio (macOS) hoặc OBS + stream key | Nhận overlay qua Browser Source |

**Cây thư mục:**

```
miu-arena/
├─ apps/
│  ├─ core/            # miu-core: Fastify + WebSocket + game engine
│  │  ├─ src/
│  │  │  ├─ bridge/    # miu-bridge: kết nối TikTok, chuẩn hóa sự kiện
│  │  │  │  ├─ tiktok.ts      # adapter thật (chỉ đọc), file duy nhất import tiktok-live-connector
│  │  │  │  ├─ mock.ts        # adapter giả lập (admin bấm nút) và phát lại bản ghi
│  │  │  │  └─ recording.ts   # ghi và đọc bản ghi live (.jsonl)
│  │  │  ├─ game/
│  │  │  │  ├─ engine.ts           # game engine: nhận LiveEvent, phát StageEvent
│  │  │  │  ├─ session-machine.ts  # state machine của phiên
│  │  │  │  ├─ scoring.ts          # tính điểm
│  │  │  │  ├─ answers.ts          # chấm đáp án
│  │  │  │  ├─ teams.ts            # vào đội, đổi đội
│  │  │  │  ├─ gifts.ts            # quà → vật phẩm
│  │  │  │  ├─ care-actions.ts     # hàng đợi hành động chăm của từng mèo
│  │  │  │  ├─ head-keepers.ts     # "Sen chính" của từng mèo trong tuần
│  │  │  │  └─ progression.ts      # EXP, level, trang phục theo cấp
│  │  │  ├─ store/     # schema drizzle, đọc ghi SQLite
│  │  │  ├─ ws/        # phát sự kiện tới overlay/admin
│  │  │  └─ server.ts
│  │  ├─ drizzle/      # migrations SQL
│  │  └─ test/
│  ├─ stage/           # miu-stage: overlay 1080×1920 (src/pixi/: hai lớp PixiJS cho ảnh đạo cụ và hiệu ứng)
│  └─ admin/           # miu-admin: bảng điều khiển
├─ packages/
│  └─ shared/          # kiểu dữ liệu, tên sự kiện dùng chung
├─ assets/
│  ├─ cats/            # thư viện clip (xem mục 7), không commit file .webm
│  ├─ items/           # ảnh đạo cụ PNG nền trong suốt, tên file = mã vật phẩm, không commit
│  ├─ effects/         # ảnh cho hiệu ứng sự kiện cả phòng (fish.png, confetti.png), không commit
│  ├─ sfx/             # nhạc nền và SFX (xem mục 6), không commit
│  └─ questions/       # câu hỏi đã duyệt (.json)
├─ tools/
│  └─ studio/          # miu-studio: sinh clip/âm thanh placeholder, kiểm tra clip (ffmpeg)
├─ config/
│  ├─ game.json        # thời gian vòng, điểm, công thức level, độ dài câu hỏi tối đa, hàng đợi chăm mèo
│  ├─ stage.json       # bố cục overlay, vùng an toàn, toast, chuyển trang, ảnh đạo cụ, hiệu ứng sự kiện cả phòng, nền sân khấu
│  ├─ audio.json       # nhạc nền, SFX từng cue, âm lượng mặc định
│  ├─ gifts.json       # quà TikTok đã biết → vật phẩm, bậc kim cương của quà lạ, ngưỡng sự kiện cả phòng
│  ├─ items.json       # vật phẩm: mã, nhóm, bậc, tên hiện cho người xem, kiểu hiệu ứng của sự kiện cả phòng
│  ├─ bridge.json      # bridge thật: thời gian chờ kết nối lại, số lần thử, timeout streak quà
│  ├─ banned-words.json # từ cấm, lọc trước khi hiện nickname và chat
│  └─ cats.json        # manifest mèo, trang phục (cấp mở khóa, viền ô), trạng thái có clip
├─ data/
│  ├─ miu.db           # SQLite (không commit)
│  └─ recordings/      # bản ghi live khi RECORD_LIVE=1 (không commit)
├─ .env                # TIKTOK_USERNAME, SIGN_API_KEY (không commit)
└─ pnpm-workspace.yaml
```

Cổng mặc định: core `localhost:4000` (HTTP + WS), stage `localhost:5173`, admin `localhost:5174`. Bản build của stage được core phục vụ tại `localhost:4000/stage` để LIVE Studio trỏ vào một địa chỉ cố định. Core cũng phục vụ clip mèo tại `/assets/cats/…`, âm thanh tại `/assets/sfx/…`, ảnh đạo cụ tại `/assets/items/…` và ảnh hiệu ứng tại `/assets/effects/…`; stage bản dev (cổng 5173) chuyển tiếp `/assets` sang core, nên bản dev và bản build dùng cùng đường dẫn.

## 5. Dữ liệu, sự kiện và state machine

Core là nguồn sự thật duy nhất: mọi sự kiện TikTok được chuẩn hóa thành `LiveEvent`, đi qua game engine, rồi core phát `StageEvent` cho overlay. Overlay không tự tính toán gì.

**Bảng SQLite:**

| Bảng | Cột chính | Ghi chú |
| --- | --- | --- |
| `players` | `user_id` (PK, id TikTok), `nickname`, `avatar_url`, `xp_total`, `xp_week`, `xp_week_key`, `first_seen`, `last_seen` | Định danh theo `user_id`, không theo nickname (nickname đổi được). `xp_week_key` là ngày thứ Hai của tuần mà `xp_week` thuộc về |
| `cats` | `id` (1–4), `name`, `level`, `xp` | Trạng thái lâu dài của 4 mèo. Cấp được tính lại từ `xp` khi core khởi động; trang phục luôn tính từ cấp nên không lưu (migration `0004_drop_cat_outfit_id` đã xóa cột `outfit_id`). Migration `0005_drop_cat_needs` đã xóa ba cột `full`, `fun`, `clean` của thanh nhu cầu đã bỏ |
| `sessions` | `id`, `started_at`, `ended_at` | Mỗi lần live = 1 phiên; `ended_at` trống nghĩa là phiên chưa End (core hỏi Tiếp tục hay End khi khởi động lại) |
| `session_winners` | `session_id`, `cat_id` | Đội thắng phiên; nhiều dòng khi hòa |
| `memberships` | `session_id`, `user_id`, `cat_id`, `switches`, `joined_at` | Đội của người chơi trong phiên |
| `questions` | `id`, `topic`, `kind`, `prompt`, `choices` (JSON), `answer`, `aliases` (JSON), `difficulty`, `approved`, `times_used`, `last_used_at` | Chỉ lấy câu `approved = 1`; `last_used_at` dùng cho luật không lặp câu trong 7 ngày |
| `rounds` | `id`, `session_id`, `number`, `question_id`, `opened_at`, `closed_at`, `winner_cat_id`, `team_scores` (JSON), `discarded` | `discarded` = vòng bị bỏ vì bấm End giữa vòng hoặc mất do crash sau checkpoint cuối |
| `answers` | `id`, `round_id`, `user_id`, `cat_id`, `text`, `correct`, `points`, `latency_ms` | Câu trắc nghiệm: mỗi người một dòng mỗi vòng (chữ cái đầu tiên). Câu tự điền: mỗi lượt đoán một dòng, tối đa 3 dòng mỗi người mỗi vòng, và chỉ lượt đúng đầu tiên có `correct` (đoán đúng rồi thì không ghi thêm). Dùng để xem lại, cân chỉnh luật và tính "Sen chính" (câu đúng của tuần, mục 2) |
| `gifts` | `id`, `session_id`, `user_id`, `gift_name`, `gift_id`, `repeat_count`, `diamonds`, `cat_id`, `item_id`, `created_at` | Mỗi streak quà đã kết thúc là một dòng (migration `0003_gifts.sql`). `diamonds` là kim cương mỗi quà, tổng streak = `diamonds × repeat_count`. `session_id` trống khi không có phiên; `cat_id` và `item_id` trống khi người tặng chưa có đội. Dùng để xem lại quà và cân chỉnh luật quà; không tính vào "Sen chính" |
| `event_log` | `id`, `ts`, `type`, `payload` (JSON) | Nhật ký thô để debug, xóa sau 7 ngày. Bảng đã có nhưng core chưa ghi |

**Sự kiện vào (bridge → core), đã chuẩn hóa** (`packages/shared/src/live-events.ts`, kiểm bằng `zod`):

```ts
type LiveEvent =
  | { type: 'chat';   userId: string; nickname: string; avatar: string; text: string; ts: number }
  | { type: 'gift';   userId: string; nickname: string; giftId: number; giftName: string;
      diamonds: number; repeatCount: number; streakEnded: boolean; ts: number } // diamonds: mỗi quà
  | { type: 'like';   userId: string; count: number; ts: number }
  | { type: 'follow'; userId: string; nickname: string; ts: number }
  | { type: 'roomJoin'; userId: string; nickname: string; ts: number }
  | { type: 'viewers'; count: number; ts: number }
  | { type: 'connection'; status: 'connected' | 'disconnected' | 'notLive' | 'reconnecting' | 'error';
      detail?: string; attempt?: number; maxAttempts?: number }
  | { type: 'streamEnd'; ts: number };   // live đã dừng: chỉ cảnh báo, không kết thúc phiên
```

`connection`: `notLive` = kênh chưa live, sẽ thử lại; `reconnecting` = kết nối hỏng hoặc rớt, sẽ thử lại; `error` = bridge đã thử hết số lần và chờ bạn bấm "Kết nối lại". `attempt` là lần thử đang chờ (đếm từ 1), `maxAttempts` là số lần thử tối đa.

**Bridge TikTok thật (`BRIDGE_MODE=tiktok`, `apps/core/src/bridge/tiktok.ts`):**

- Đọc live của kênh `TIKTOK_USERNAME` bằng `tiktok-live-connector`, chỉ đọc: không đăng nhập, không gửi session hay cookie, không bật `authenticateWs`, không gửi comment. Đọc được live của kênh khác, không cần tài khoản TikTok.
- Thư viện ký mỗi lần kết nối qua máy chủ ký Euler Stream. `SIGN_API_KEY` không bắt buộc: không có key vẫn kết nối được, key chỉ nâng giới hạn ký. Theo trang giá Euler Stream (đọc ngày 22/12/2026), gói miễn phí có key cho khoảng 1.500 lượt ký mỗi ngày và 100 phòng live mỗi ngày; giới hạn khi không có key không được công bố. Mỗi lần kết nối lại tốn một lượt ký, nên số lần thử có giới hạn.
- Tắt việc thư viện phát lại chat cũ khi vừa kết nối (`processInitialData: false`), và bỏ mọi sự kiện đến khi kết nối chưa xong, nên comment từ trước lúc kết nối không bao giờ thành câu trả lời.
- Chuẩn hóa sự kiện thư viện sang `LiveEvent`: `chat`, `gift`, `like`, `follow`, `member` → `roomJoin`, `roomUser` → `viewers`, `streamEnd`. `userId` là id số của TikTok (`user.id`) dưới dạng chuỗi, để id 64 bit không mất chữ số; nickname lấy `user.nickname`, thiếu thì lấy `user.displayId` (tên @ của người xem), thiếu cả hai thì là "Khách" kèm 4 số cuối của id (`unnamedViewer` trong `vi.ts`). Sự kiện không đọc được (kể cả `disconnected` và `error` của thư viện) được kiểm bằng zod; sự kiện hỏng bị bỏ và ghi log.
- Streak quà: quà gửi liên tiếp được (loại streak của TikTok) chỉ chuyển cho core một lần, khi streak kết thúc. Nếu tín hiệu kết thúc không bao giờ đến (vd rớt mạng giữa streak), bridge tự đóng streak sau `giftStreakTimeoutSeconds` (10 giây) không có cập nhật, với số lần lặp cuối cùng. Quà không streak được chuyển ngay.
- Kết nối lại: kết nối hỏng, rớt hoặc kênh chưa live thì bridge thử lại sau 5, 15, 30, 60, 60… giây (`reconnectDelaysSeconds`, số cuối lặp lại), tối đa `maxReconnectAttempts` (10) lần; kết nối được thì đếm lại từ đầu. Mỗi lần thử tạo một kết nối mới của thư viện (gắn lại các handler) và bỏ kết nối vừa hỏng, không gọi lại `connect()` trên kết nối cũ. Thử hết mà vẫn hỏng: bridge báo `error` và dừng. Các số này nằm trong `config/bridge.json` và bắt buộc phải có (code không có giá trị mặc định).
- Admin hiện trạng thái bridge: "đã kết nối", "mất kết nối", "kênh chưa live", "đang kết nối lại (lần 3/10)", "đã dừng thử kết nối lại" kèm cảnh báo. Nút "Kết nối lại" chỉ hiện khi bridge không còn tự thử: đã thử hết số lần (`error`) hoặc đã dừng (`disconnected`). Lúc bridge đang tự thử lại (`reconnecting` hoặc `notLive`) nút bị ẩn và core bỏ qua lệnh `restartBridge`, vì khởi động lại sẽ đếm lại số lần thử từ đầu, vượt giới hạn lượt ký. Bấm nút thì core dừng rồi khởi động lại bridge.
- Game chỉ phụ thuộc `LiveEvent`; `tiktok.ts` là file duy nhất import thư viện, nên đổi thư viện chỉ sửa file này.

**Ghi và phát lại live (`apps/core/src/bridge/recording.ts`):**

- `RECORD_LIVE=1`: mọi `LiveEvent` bridge phát ra được ghi kèm giờ đến, mỗi sự kiện một dòng JSON `{"at": <ms>, "event": <LiveEvent>}`, vào `data/recordings/live-<giờ UTC>.jsonl` (không commit, vì có id, nickname và comment của người xem). Lỗi ghi file chỉ ghi log, không dừng core.
- Không bật `RECORD_LIVE=1` cùng `REPLAY_FILE`: core từ chối khởi động (lỗi env), vì bản phát lại sẽ bị ghi thành một bản ghi mới.
- Phát lại (chỉ chế độ mock): `REPLAY_FILE` (đường dẫn tính từ thư mục gốc repo) và `REPLAY_SPEED` (vd 5 = nhanh gấp 5 lần). Bridge mock phát lại bản ghi lúc core khởi động, giữ khoảng cách giữa các sự kiện theo tốc độ đã chọn, đóng dấu giờ phát lại, qua đúng đường đi của sự kiện live. Bỏ qua sự kiện `connection` trong bản ghi; dòng hỏng được ghi log rồi bỏ qua; dừng core thì dừng phát lại (bridge mock luôn "đã kết nối" nên không có nút "Kết nối lại").

**Sự kiện ra (core → stage/admin qua WebSocket):**

| Sự kiện | Dữ liệu | Overlay làm gì |
| --- | --- | --- |
| `state.snapshot` | Toàn bộ trạng thái | Vẽ lại từ đầu (khi overlay vừa mở hoặc kết nối lại) |
| `session.state` | `state`, `roundNumber`, `autoAdvance`, `paused` | Biết phiên đang ở bước nào |
| `team.joined` | `userId`, `nickname`, `catId`, `switched` | Toast vào đội hoặc đổi đội |
| `round.opened` | `roundId`, `number`, `prompt`, `choices` (trống với câu tự điền), `guessLimit`, `endsAt` | Câu hỏi trượt vào + vòng đếm ngược tính từ `endsAt`, SFX mở câu; phát lại với `endsAt` mới sau khi resume (không phát lại SFX) |
| `round.tick` | `answeredByTeam` | Số thành viên đã trả lời trên ô mèo từng đội |
| `round.closed` | `answer`, `correctPlayers`, `teamScores`, `comebackCatIds`, `winnerCatId`, `topPlayers` | Tô xanh đáp án đúng, banner đội thắng vòng, người đúng nhanh nhất, điểm vòng trên ô mèo; SFX hiện đáp án |
| `team.reminder` | `nicknames`, `others` | Toast nhắc gộp cho người chưa có đội (tối đa 1 dòng mỗi vòng) |
| `player.score` | `nickname`, `catId`, `points`, `rank` | Toast trả lời `!diem` |
| `session.result` | `teams`, `winnerCatIds`, `players`, `rounds`, `catExpGained`, `levelUps` (`catId`, `level`, `outfitId`) | Màn tổng kết khi bấm End: đội thắng, điểm đội, top 3, EXP mỗi mèo nhận, dòng lên cấp |
| `cats.updated` | `cats` (cấp, `exp`, `levelStartExp`, `nextLevelExp`, `outfitId`) | Cập nhật cấp và thanh EXP trên ô mèo; gửi khi vào `summary`, trước mọi `cat.levelup`. Mèo vẫn mặc trang phục cũ; trang phục vừa mở khóa đến sau bằng `cat.outfit` |
| `admin.warning` | `kind`, `text` | Chỉ admin: live đã dừng, hết câu hỏi chưa dùng trong 7 ngày, overlay bị chặn âm thanh (`audioBlocked`) |
| `admin.warningCleared` | `kind` | Chỉ admin: gỡ cảnh báo khi vấn đề đã hết (vd âm thanh phát lại được) |
| `audio.settings` | `musicOn`, `masterVolume` | Bật/tắt nhạc nền, đổi âm lượng tổng |
| `session.unfinished` | `sessionId`, `startedAt`, `rounds` | Chỉ admin: hỏi Tiếp tục hay End phiên chưa End |
| `cat.play` | `catId`, `state` (idle, dance, sad, hoặc hành động chăm eat, play, groom), `outfitId`, `itemId` (mã vật phẩm của hành động chăm, mã sự kiện cả phòng khi nhảy cho nó; `null` với trạng thái của game) | Đổi clip ngay, crossfade khoảng 150ms; hiện ảnh đạo cụ của `itemId` khi `state` là eat, play hoặc groom. Hành động chăm và điệu nhảy của sự kiện cả phòng cũng đến bằng sự kiện này; core gửi lại trạng thái của game khi hành động hết |
| `roomEvent.started` | `roomEvent` (`id`, `itemId`, `effect`, `startedAt`, `endsAt`) | Cả 4 mèo bắt đầu nhảy cho một sự kiện cả phòng (gửi sau `cat.play` của 4 mèo): phát hiệu ứng `effect` từ `startedAt` tới `endsAt` (`care.actionSeconds` sau) và SFX `roomEvent`. `id` đánh số từ 1 theo thứ tự sự kiện cả phòng đến từ lúc core khởi động |
| `roomEvent.ended` | `id` | Mèo thôi nhảy: đủ thời gian, hoặc `celebrate`/`summary` cắt ngang. Sự kiện bị cắt sau đó phát lại đủ thời gian với cùng `id` (gửi lại `roomEvent.started` với giờ mới) |
| `headKeepers.updated` | `headKeepers` (mỗi mèo: `userId`, `nickname`, `correctAnswers`, hoặc `null`) | "Sen chính" của tuần; gửi khi phiên vào `idle`, `lobby` và `summary` (mục 2) |
| `gift.received` | `userId`, `nickname`, `catId`, `item` (mã, nhóm, bậc, tên); `catId` và `item` là `null` khi người tặng chưa có đội | Toast cảm ơn theo mẫu xoay vòng của nhóm vật phẩm, sự kiện cả phòng, hoặc cảm ơn kèm nhắc vào đội; overlay tự viết dòng chữ và cắt nickname |
| `bridge.status` | `bridge` (`mode`, `status`, `detail`, `attempt`, `maxAttempts`) | Admin hiện trạng thái bridge và nút "Kết nối lại"; stage chỉ hiện trong bảng debug (`?debug=1`) |
| `cat.levelup` | `catId`, `level`, `outfitId` (trang phục lần lên cấp này mở khóa, `null` nếu không có) | Phát clip lên cấp một lần rồi về clip cũ, toast "<mèo> lên cấp N!", hoặc "<mèo> lên cấp N, mặc đồ mới!" khi mở khóa trang phục; SFX một lần cho cả đợt. Core gửi liền mọi `cat.levelup` của phiên, trước mọi `cat.outfit` |
| `cat.outfit` | `catId`, `outfitId` | Mèo mặc trang phục vừa mở khóa khi lên cấp. Overlay giữ trang phục cũ (viền ô) đến hết clip lên cấp rồi mới đổi sang trang phục mới; quà không bao giờ đổi trang phục |
| `leaderboard` | `teams`, `players` (top 5) | Bảng xếp hạng trượt vào lúc `intermission` |
| `viewer.followed` | `userId`, `nickname` | Toast follow; overlay tự viết dòng chữ và cắt nickname như mọi toast có nickname |
| `toast` | `kind`, `text` | Thông báo ngắn core viết sẵn chữ, không chứa nickname. Hiện core chưa gửi loại nào: toast quà đến bằng `gift.received` |

Mỗi sự kiện có `seq` tăng dần; overlay thấy lệch `seq` thì xin `state.snapshot` mới. Snapshot có thêm `audio` (`musicOn`, `masterVolume`), `bridge`, `catPlay` (clip từng mèo đang phát, kể cả hành động chăm), `catItems` (mã vật phẩm của hành động chăm từng mèo đang phát, `null` nếu không có; overlay mở giữa lúc mèo đang ăn vẫn hiện đúng ảnh đạo cụ), `roomEvent` (sự kiện cả phòng mèo đang nhảy, như trong `roomEvent.started`, hoặc `null`; overlay mở giữa chừng hiện hiệu ứng nhưng không phát SFX), `headKeepers` (như `headKeepers.updated`) và với mỗi mèo: `exp`, `levelStartExp`, `nextLevelExp`, `outfitId` (trang phục cao nhất mà cấp của mèo đã mở) và `outfits` (mọi trang phục trong manifest: cấp mở khóa, viền ô, các trạng thái có clip).

**Tin nhắn gửi lên core (stage/admin → core qua WebSocket), kiểm bằng `zod`:**

| Tin nhắn | Ai gửi | Tác dụng |
| --- | --- | --- |
| `hello` | stage, admin | Báo vai trò khi kết nối |
| `snapshot.request` | stage, admin | Xin `state.snapshot` mới |
| `host.command` | admin | Lệnh của bạn: `startSession`, `nextRound`, `setAutoAdvance`, `pause`, `resume`, `endSession`, `resolveUnfinishedSession`, `setMusic` (bật/tắt nhạc nền), `setMasterVolume` (0–1), `restartBridge` (nút "Kết nối lại", dùng được ở mọi trạng thái phiên, nhưng chỉ khi bridge đã thử hết số lần hoặc đã dừng) |
| `admin.simulate`, `admin.simulateViewers`, `admin.simulateAnswers` | admin | Chỉ chế độ mock: sự kiện giả, người xem giả, trả lời giả |
| `admin.simulateGift` | admin | Chỉ chế độ mock: một streak quà đã kết thúc (`gift`: mã, tên, kim cương; `repeatCount`; `catId` là đội của người tặng giả, `null` = người tặng chưa có đội). Quà lạ dùng mã 0, không config nào có |
| `admin.simulateGiftRain` | admin | Chỉ chế độ mock, nút "Mưa quà": `count` người xem giả mới (admin gửi 30), mỗi người vào một đội ngẫu nhiên và gửi một quà ngẫu nhiên cùng lúc: quà đã biết theo giá trong `config/gifts.json`, hoặc quà lạ có số kim cương bằng mức đầu của một bậc (`tierBands`) hoặc bằng ngưỡng sự kiện cả phòng (`roomEventMinDiamonds`) |
| `stage.audioBlocked` | stage | Trình duyệt chặn phát âm thanh; core bật cảnh báo `audioBlocked` cho admin |
| `stage.audioResumed` | stage | Âm thanh phát lại được; core gỡ cảnh báo |

**State machine của phiên (`xstate`):**

```
idle ──start──▶ lobby ──nextRound──▶ answering ──timeout──▶ reveal ──▶ celebrate ──▶ intermission
                 ▲                                                                 │
                 └──────────────────── auto / nextRound ───────────────────────┘
(mọi trạng thái) ──pause──▶ paused ──resume──▶ trạng thái cũ
(mọi trạng thái) ──end──▶ summary (tính EXP, lưu DB) ──▶ idle
```

- `lobby`: chỉ nhận vào đội (và quà), mèo idle; bạn chào người xem.
- `answering`: nhận đáp án 20 giây (tên trạng thái không dùng `question` để khỏi trùng với "câu hỏi" trong ngân hàng). `reveal`: 4 giây. `celebrate`: độ dài clip dance (5–8 giây), bỏ qua khi vòng không có đội thắng. `intermission`: 10–15 giây.
- Vào đội được xử lý ở mọi trạng thái trừ `summary`. Quà được xử lý ở mọi trạng thái, kể cả `summary`; hành động chăm chờ qua `celebrate` và `summary` (mục 2).
- Chế độ tự động sang vòng mới bật mặc định (bạn chỉ trông máy qua admin); có thể tắt để bấm tay.
- `paused` giữa lúc nhận đáp án: đồng hồ dừng, comment đến trong lúc dừng không tính là câu trả lời; `resume` chạy tiếp thời gian còn lại. Vào đội vẫn hoạt động khi dừng.
- Bấm End khi vòng đang dở: bỏ vòng đó, không tính điểm, rồi mới sang `summary`.
- Trong `summary`, mèo của đội thắng phiên nhảy (hòa thì mọi đội đồng vô địch cùng nhảy), các mèo còn lại buồn; phiên không có đội thắng thì cả 4 mèo idle. Hết `summary`, cả 4 mèo về idle. End phiên dở sau khi khởi động lại cũng vậy.

**Kết thúc phiên và an toàn dữ liệu:**

- Phiên chỉ kết thúc khi bạn bấm End; không tự kết thúc theo thời gian.
- Khi thư viện đọc live báo live đã dừng mà phiên chưa End, admin hiện cảnh báo lớn "Live đã dừng, bấm End để lưu EXP".
- Điểm được lưu xuống DB sau mỗi 3 vòng (số vòng đặt trong `config/game.json`). Nếu crash, mất tối đa phần điểm của các vòng chưa lưu.
- Core khởi động lại mà còn phiên chưa End: admin hỏi **Tiếp tục** hay **End và tính EXP**.

**Chấm đáp án:** chuẩn hóa bỏ dấu, chữ thường, bỏ khoảng trắng và emoji; khớp với `answer` hoặc `aliases`; câu trả lời chữ cho phép sai 1 ký tự khi đáp án dài từ 6 ký tự (khoảng cách Levenshtein ≤ 1; số ký tự đặt ở `round.fillInTypoMinLength` trong `config/game.json`).

## 6. Overlay và âm thanh

Overlay (`miu-stage`) là một sân khấu cố định 1080×1920 (đơn vị px của stage), tự co giãn cho vừa cửa sổ. Overlay chỉ vẽ những gì core gửi: một module thuần (stage presenter) nhận snapshot, chuỗi `StageEvent` và thời gian hiện tại, rồi trả về mọi thứ cần vẽ (header, nội dung vùng giữa, clip và ảnh đạo cụ từng mèo, hiệu ứng sự kiện cả phòng, toast, SFX cần phát). Component React và hai lớp PixiJS chỉ hiển thị kết quả đó. Mọi số đo, thời gian và âm thanh nằm trong `config/stage.json` và `config/audio.json`; chữ hiện cho người xem nằm trong `packages/shared/src/i18n/vi.ts`.

**Vùng an toàn:** giao diện TikTok che mất thông tin chủ live ở trên, cột nút ở cạnh phải và khung comment ở dưới. Lề vùng an toàn: trên 160px, phải 160px, dưới 480px, trái 48px, còn lại hộp 872×1280 (x 48–920, y 160–1440). Đây mới là ước lượng đầu; chỉnh `layout.safeArea` trong `config/stage.json` sau khi xem thử trong LIVE Studio. Vùng an toàn áp dụng cho chữ và thông tin người xem cần đọc (panel, toast, ô mèo, ảnh đạo cụ). Hiệu ứng trang trí trên nền, như hiệu ứng sự kiện cả phòng, cố ý phủ cả sân khấu 1080×1920, kể cả phần ngoài vùng an toàn: giao diện TikTok che bớt cũng không mất thông tin gì.

**Bố cục A:** ba khối xếp từ trên xuống, tất cả nằm trong vùng an toàn. Số đo khai báo ở `layout.zones` của `config/stage.json`; lúc nạp config, `zod` kiểm mọi vùng nằm trong vùng an toàn và không vùng nào chồng lên vùng khác.

| Vùng | Vị trí (x, y) | Kích thước | Nội dung |
| --- | --- | --- | --- |
| Header (`header`) | 48, 160 | 872×90 | Tên game, bộ đếm "Câu x", nhãn "Mèo do AI tạo" |
| Vùng nội dung (`content`) | 48, 266 | 872×390 | Thay đổi theo trạng thái phiên (bảng dưới) |
| Dải toast (`toastStrip`) | 48, 656 | 872×150 | Sát mép dưới vùng nội dung; vùng nội dung + dải toast cao 540px |
| Lưới mèo (`catGrid`) | 48, 822 | 872×616 | Lưới 2×2 ô mèo, khe 16px (`catTileGap`), mỗi ô khoảng 428×300 |

- Header, khối nội dung + toast và lưới mèo cách nhau 16px.
- Ô mèo không bao giờ bị che: không panel, toast hay banner nào vẽ đè lên lưới mèo, ở bất kỳ trạng thái nào. Thứ duy nhất vẽ lên ô mèo là ảnh đạo cụ, và chỉ bên trong khung clip, không đè lên chữ.
- Bộ đếm "Câu x" (vd "Câu 3"): phiên không có số câu cố định, bạn bấm End mới hết, nên không hiện tổng số câu.

**Ô mèo:** bên trái là clip vuông khoảng 212px (nhỏ hơn chiều cao ô để cột thông tin còn đủ chỗ cho chữ 36px), viền ô theo trang phục mèo đang mặc (`border` của trang phục trong manifest: một màu, hoặc dải màu gradient; trong config hiện tại trang phục `default` có viền màu đội). Bên phải, từ trên xuống:

- Tên mèo và cấp ("Cấp 3").
- Thanh tiến độ tới cấp sau, màu đội, vẽ từ `exp`, `levelStartExp`, `nextLevelExp` của mèo trong snapshot.
- Số thành viên đội (biểu tượng + số).
- Trong lúc nhận đáp án: số thành viên đội đã trả lời (biểu tượng + số).
- Khi hiện đáp án (`reveal`, `celebrate`): điểm vòng của đội (vd "+12,5").
- Ô phát sáng màu vàng trong lúc mèo phát clip lên cấp.

Trong lúc mèo làm hành động chăm, ảnh đạo cụ của món nảy vào góc dưới bên phải khung clip (bên dưới).

**Vùng nội dung theo trạng thái phiên:**

| Trạng thái | Vùng nội dung hiện |
| --- | --- |
| `idle`, `lobby` | Hướng dẫn vào đội: comment 1, 2, 3 hoặc 4, kèm số và tên từng mèo ("Sắp bắt đầu!" khi đang ở `lobby`). Luân phiên với trang "Sen chính tuần này" mỗi `content.pageSeconds` (8 giây, mục 2) |
| `answering` | Câu hỏi, 4 lựa chọn A–D hoặc gợi ý câu tự điền, vòng đếm ngược ở góc trên bên phải |
| `reveal`, `celebrate` | Đáp án đúng tô xanh, banner đội thắng vòng hoặc dòng "Vòng này không có đội thắng", 3 người đúng nhanh nhất |
| `intermission` | Bảng xếp hạng: điểm phiên từng đội, số vòng thắng, top 5 người chơi |
| Tạm dừng (mọi trạng thái) | "Tạm dừng, chờ chút nhé"; mèo idle, trừ mèo đang làm hành động chăm |
| `summary` | Đội thắng phiên, điểm từng đội, top 3 người chơi, EXP mỗi mèo nhận, dòng lên cấp. Luân phiên với trang "Sen chính tuần này" mỗi `content.pageSeconds` (mục 2) |

Vòng đếm ngược tính ngay trên stage từ `endsAt` của vòng, nhấp nháy trong 5 giây cuối (`content.urgentSeconds`). Số người trong từng danh sách đặt ở `content` của `config/stage.json` (`fastestPlayers`, `leaderboardPlayers`, `summaryPlayers`).

**Toast:** mọi thông báo ngắn đi qua một dải toast duy nhất: vào đội hoặc đổi đội, follow, cảm ơn quà (mục 2), trả lời `!diem`, dòng nhắc vào đội, lên cấp. Thẻ `!diem` riêng của tuần 2 cũng đã chuyển thành toast.

- Tối đa 3 toast trên màn hình (`toasts.maxVisible`), mới nhất ở dưới cùng, mỗi cái hiện 3 giây (`toasts.seconds`).
- Toast dư xếp hàng chờ, hiện dần khi toast trước hết giờ. Dải toast hiện được khoảng 1 toast mỗi giây, nên hàng chờ có giới hạn: tối đa 6 toast chờ (`toasts.maxQueued`). Hàng chờ đầy thì bỏ toast cảm ơn quà, sự kiện cả phòng hoặc follow cũ nhất đang chờ (kể cả toast vừa đến), các toast sau được hiện sớm lên. Toast lên cấp, vào đội, đổi đội, trả lời `!diem` và nhắc vào đội không bao giờ bị bỏ; nếu hàng chờ toàn những toast này thì vẫn nhận thêm.

**Dễ đọc trên điện thoại:**

- Mọi chữ người xem cần đọc tối thiểu 36px (đơn vị stage), không có ngoại lệ. Trên màn tổng kết, mỗi đội một dòng 36px: tên mèo, điểm đội, EXP và cột lên cấp ("Cấp N · đồ mới!" hoặc "Lên cấp N!"). Cột lên cấp rộng 264px, đủ cho "Cấp N · đồ mới!" trên một dòng, nên 4 mèo cùng mở khóa trang phục vẫn vừa vùng nội dung; toast lên cấp vẫn ghi đủ "<mèo> lên cấp N, mặc đồ mới!".
- Câu hỏi 56px khi vừa 2 dòng; đề dài hơn 38 ký tự (`content.largePromptMaxChars`) hiện ở cỡ 44px, tối đa 3 dòng. Câu dài quá 75 ký tự bị từ chối lúc nạp (mục 2). Hai con số này tính từ khung chữ của câu hỏi rộng 688px (vùng nội dung 872px trừ lề panel 2×24px và 136px chừa cho vòng đếm ngược), mỗi ký tự khoảng 0,625em: dòng 44px chứa 25 ký tự, dòng 56px chứa 19 ký tự. Câu 56px chỉ được 2 dòng để bốn đáp án và dòng gợi ý vẫn vừa bên dưới.
- Nickname dài hơn 16 ký tự bị cắt (đếm theo ký tự người xem thấy: chữ có dấu hay emoji tính là một) và thêm "…" (`content.nicknameMaxChars`).
- Chữ nằm trên panel tối bán trong suốt.

**Chuyển động:** chữ và panel chỉ dùng CSS transition và animation, không thư viện: câu hỏi trượt vào khi mở vòng, vòng đếm ngược nhấp nháy 5 giây cuối, đáp án đúng chuyển xanh, banner đội thắng, bảng xếp hạng và trang "Sen chính" trượt vào, toast hiện ra và biến mất. Ảnh đạo cụ nảy vào và hiệu ứng sự kiện cả phòng do PixiJS vẽ (bên dưới).

**Nền sân khấu:** overlay tự vẽ nền để live không camera không bị chữ trôi trên nền đen. Bản đầu là gradient placeholder đặt ở `layout.background` trong `config/stage.json` (hiện `#312e81` → `#0f172a`, từ trên xuống); sau này thay bằng ảnh.

**Tham số dev trên URL:** chỉ dùng khi kiểm tra, ghép được với nhau (vd `localhost:5173/?guides=1&debug=1`). URL live `localhost:4000/stage` không mang tham số nào, nên người xem không bao giờ thấy chúng.

| Tham số | Tác dụng |
| --- | --- |
| `?guides=1` | Tô các vùng giao diện TikTok che và viền từng vùng của bố cục, để kiểm trước khi live |
| `?debug=1` | Hiện bảng debug sự kiện live (mặc định ẩn) |
| `?transparent=1` | Bỏ nền sân khấu, khi muốn dùng nền riêng trong LIVE Studio; hiệu ứng sự kiện cả phòng vẫn vẽ (trên nền trong suốt) |

**Clip mèo trên overlay:** mỗi ô mèo phát clip bằng một thẻ `<video>` DOM (tắt tiếng; loop, trừ clip lên cấp). PixiJS không vẽ lại clip: clip vẫn là `<video>`, PixiJS chỉ thêm hai lớp canvas trong suốt, không nhận chuột (`apps/stage/src/pixi/`): một lớp phủ cả sân khấu, nằm sau mọi panel, toast và ô mèo, ngay trên nền sân khấu, cho hiệu ứng sự kiện cả phòng; một lớp phủ lên lưới mèo cho ảnh đạo cụ, chỉ vẽ bên trong khung clip của từng ô (cắt theo khung clip đo từ DOM, kể cả góc bo). Hai lớp chỉ vẽ những gì stage presenter đưa, không có logic game. Toàn bộ phần vẽ ô mèo bằng DOM nằm trong một component (`CatTile`).

- Đường dẫn clip lấy từ manifest và trang phục hiện tại của mèo (`outfitId` trong snapshot và trong `cat.play`): `assets/cats/<catId>/<outfitId>/<state>.webm`. Trang phục không có clip cho một trạng thái (vd hành động chăm) thì mượn clip trạng thái đó của trang phục `default`; trạng thái không trang phục nào có thì phát idle. Nhờ vậy trang phục mới chỉ cần thêm dòng manifest và ba clip idle, dance, sad.
- Đổi trạng thái: chuyển clip ngay, clip mới crossfade đè lên clip cũ trong khoảng 150ms.
- Lên cấp (`cat.levelup`): mèo phát clip `assets/cats/<catId>/levelup.webm` một lần trong `catClips.levelUpClipSeconds` giây (4 giây, khớp độ dài clip) rồi về clip đang phát (trong `summary` là nhảy hoặc buồn); các mèo lên cấp cùng lúc phát cùng lúc. Lần lên cấp mở khóa trang phục: clip lên cấp phát với viền ô của trang phục cũ, hết clip thì mèo hiện trong trang phục mới với viền mới.
- Khi đang tạm dừng, core cho mèo về idle, trừ mèo đang làm hành động chăm (hành động chăm vẫn phát khi tạm dừng).
- Clip lỗi hoặc thiếu file: ô hiện hình tròn tĩnh màu đội kèm tên mèo, overlay không bị vỡ.
- Clip, ảnh và âm thanh do core phục vụ tại `/assets/cats/…`, `/assets/items/…`, `/assets/effects/…` và `/assets/sfx/…` (mục 4).

**Ảnh đạo cụ:** khi mèo bắt đầu một hành động chăm, ảnh của món vật phẩm (vd cá hồi) nảy vào góc dưới bên phải khung clip và biến mất ngay khi hành động kết thúc. Số đo ở `props` trong `config/stage.json`: cạnh ảnh `size` 96px, cách mép dưới và mép phải khung clip `margin` 8px, nảy từ 40% (`popInFrom`) lên đủ cỡ trong `popInMs` 250ms. Mỗi món đồ ăn, đồ chơi, chăm sóc có một ảnh (12 ảnh), tên file là mã vật phẩm: `assets/items/food-salmon.png`, overlay tải tại `/assets/items/<mã vật phẩm>.png`. Quà lạ thành đồ ăn theo bậc kim cương nên hiện ảnh món đồ ăn của bậc đó. Mỗi hành động chăm trong hàng đợi hiện ảnh của món riêng nó khi tới lượt. Không hiện ảnh đạo cụ khi mèo nhảy cho sự kiện cả phòng, lúc `celebrate`, `summary` (hành động chăm đã chờ) và khi đang phát clip lên cấp. Ảnh lỗi hoặc thiếu file thì không vẽ gì.

**Hiệu ứng sự kiện cả phòng:** mỗi sự kiện cả phòng trong `config/items.json` chọn một trong ba kiểu hiệu ứng có sẵn ở `effect` (`zod` kiểm lúc nạp): `fishRain` (Mưa cá: 26 con cá cỡ 90–150px rơi từ trên xuống, đung đưa), `buffet` (Tiệc buffet: pháo giấy và 4 ảnh đồ ăn bay từ dưới lên, xoay), `disco` (Disco: 5 vệt đèn mờ từ mép trên quét qua lại, mỗi lượt quét 6 giây, màu đổi dần; không nhấp nháy, độ sáng giữ nguyên, an toàn cho người nhạy cảm với ánh sáng). Hiệu ứng mờ dần vào và ra trong 0,4 giây, kéo dài đúng lúc cả 4 mèo nhảy (`care.actionSeconds`, 4 giây, theo `startedAt`/`endsAt` của core nên overlay mở giữa chừng vẫn khớp giờ; lớp hiệu ứng chạy theo đúng giờ presenter dùng nên hiệu ứng đã hết không bật lại), vẽ trên lớp PixiJS phủ cả sân khấu 1080×1920 phía sau panel và ô mèo nên không bao giờ che chữ hay mèo (panel và ô mèo hơi trong suốt nên hiệu ứng hiện mờ phía sau chúng; hiệu ứng là trang trí nên được tràn ra ngoài vùng an toàn), và phát SFX `roomEvent` một lần mỗi sự kiện. Các số đo trên (thời gian mờ, số ảnh, cỡ và tốc độ ảnh, số vệt đèn, thời gian quét và đổi màu) nằm ở `effects` trong `config/stage.json`; `zod` kiểm lúc nạp, và không cho lượt quét disco dưới 1 giây để đèn không thể nhấp nháy quá 3 lần mỗi giây. Sự kiện bị `celebrate` hoặc `summary` cắt ngang thì hiệu ứng dừng và phát lại từ đầu khi mèo nhảy lại, không phát SFX lần nữa. Quà thường không có âm thanh. Thêm sự kiện mới chỉ cần chọn một kiểu có sẵn, không sửa code; thêm kiểu mới thì phải sửa code.

**Âm thanh (`config/audio.json`):** overlay phát nhạc nền loop và SFX cho các khoảnh khắc chính. Stage presenter quyết định cue nào phát từ các sự kiện nhận được; trình phát âm thanh trên stage (thẻ audio DOM) chỉ làm theo.

| Cue | File mặc định | Âm lượng | Khi nào phát |
| --- | --- | --- | --- |
| `music` | `assets/sfx/music-loop.wav` | 0,4 | Nhạc nền loop suốt buổi |
| `questionOpen` | `assets/sfx/question-open.wav` | 1 | Câu hỏi mở (resume không phát lại) |
| `countdownTick` | `assets/sfx/countdown-tick.wav` | 1 | Mỗi giây trong 5 giây cuối (`countdownTickSeconds`) |
| `reveal` | `assets/sfx/reveal.wav` | 1 | Hết giờ, hiện đáp án |
| `roundWinner` | `assets/sfx/round-winner.wav` | 1 | Vào `celebrate` khi vòng có đội thắng |
| `levelUp` | `assets/sfx/level-up.wav` | 1 | Một lần cho cả đợt lên cấp, không phải mỗi mèo một lần |
| `roomEvent` | `assets/sfx/room-event.wav` | 1 | Lúc hiệu ứng sự kiện cả phòng bắt đầu, một lần mỗi sự kiện (không phát lại khi sự kiện bị cắt ngang rồi nhảy lại). Quà thường không có âm thanh, để live đông không bị ồn |

Âm lượng từng cue nhân với âm lượng tổng. `defaults` trong `config/audio.json` (nhạc bật, âm lượng tổng 1) là giá trị lúc core khởi động. Bản đầu dùng âm thanh placeholder do `miu-studio` sinh (mục 7); thay bằng nhạc và SFX có license trước khi live thật.

**Điều khiển âm thanh trong admin:** khung "Âm thanh" có công tắc "Nhạc nền" và thanh trượt "Âm lượng tổng" (0–100%).

- Hai điều khiển gửi lệnh host `setMusic` và `setMasterVolume` lên core. Core giữ giá trị trong snapshot (`audio`) và phát `audio.settings`, nên overlay tải lại vẫn theo đúng thiết lập (không bật lại nhạc bạn đã tắt).
- Thiết lập chỉ nằm trong bộ nhớ của core: khởi động lại core thì về giá trị `defaults` trong config.
- Tắt nhạc nền: nhạc dừng ngay, SFX vẫn phát. Dùng khi bị cảnh báo bản quyền nhạc giữa buổi live.

**Cảnh báo overlay bị chặn âm thanh:** nếu browser source chặn tự phát âm thanh (autoplay), overlay im lặng và không hiện gì cho người xem (không có nút "bấm để bật tiếng"). Stage chỉ gửi `stage.audioBlocked` lên core, core bật cảnh báo admin loại `audioBlocked`: "Overlay đang bị chặn âm thanh… Hãy click vào browser source (trong LIVE Studio/OBS chọn Interact) để bật âm thanh." Khi âm thanh phát lại được, stage gửi `stage.audioResumed` và core gỡ cảnh báo (`admin.warningCleared`); overlay đóng hoặc tải lại cũng gỡ cảnh báo của nó. Browser source trong OBS thường cho tự phát; LIVE Studio chưa kiểm chứng; Chrome khi dev cần click một lần vào trang.

## 7. Pipeline tạo mèo bằng AI

Mèo là thư viện clip tạo sẵn, không tạo trong lúc live. Bản đầu cần 64 clip:

- 48 clip trạng thái: 4 mèo × 4 trang phục (`default` và ba trang phục mở ở cấp 2, 4, 7) × 3 trạng thái (idle, dance, sad).
- 12 clip chăm mèo: 4 mèo × (ăn, chơi, chải lông), chỉ làm với trang phục `default`. Clip chải lông (`groom`) vẽ sẵn hiệu ứng lấp lánh quanh mèo; stage không vẽ thêm. Trang phục khác mượn clip này, nên khi diễn clip chăm trang phục tạm ẩn rồi hiện lại khi hết hành động. Bản sau có thể làm clip chăm cho từng trang phục (thêm 36 clip).
- 4 clip lên cấp, mỗi mèo một clip dùng chung cho mọi trang phục.

**Ảnh đạo cụ và ảnh hiệu ứng:** ngoài clip, cần 12 ảnh đạo cụ (một ảnh cho mỗi món đồ ăn, đồ chơi, chăm sóc trong `config/items.json`) và 2 ảnh cho hiệu ứng sự kiện cả phòng: `assets/effects/fish.png` (con cá, cho `fishRain`) và `assets/effects/confetti.png` (vài mảnh pháo giấy, cho `buffet`, cùng 4 ảnh đạo cụ đồ ăn). `disco` chỉ vẽ hình, không cần ảnh. Danh sách ảnh hiệu ứng nằm trong code (`ROOM_EFFECT_PICTURES` ở `packages/shared/src/gift-config.ts`), không trong config. Ảnh không phụ thuộc mèo hay trang phục, nên làm một lần dùng cho cả 4 mèo.

| Thuộc tính | Giá trị |
| --- | --- |
| Định dạng | PNG nền trong suốt (kênh alpha), màu sRGB, ảnh tĩnh. Overlay và trình kiểm chỉ nhận đuôi `.png` |
| Kích thước | 512×512, món nằm giữa, chừa lề khoảng 8% để không bị cắt khi nảy; trên stage ảnh đạo cụ hiện 96px, ảnh hiệu ứng 90–150px, nên 512px đủ nét khi LIVE Studio phóng to |
| Tên file | Ảnh đạo cụ theo mã vật phẩm: `assets/items/food-salmon.png`; ảnh hiệu ứng theo thứ nó vẽ: `assets/effects/fish.png`, `assets/effects/confetti.png` |
| Phong cách | Cùng phong cách vẽ với mèo, nhìn từ góc hơi chếch, không chữ, không bóng đổ ra ngoài nền |

Công cụ tạo ảnh AI thường xuất PNG hoặc JPG có nền: tách nền (công cụ xóa nền của Canva, remove.bg hoặc `rembg` chạy local) rồi xuất PNG trong suốt trước khi bỏ vào `assets/items/`. Ảnh tĩnh là đủ: hiệu ứng nảy, rơi, bay do PixiJS làm, không cần ảnh động.

**Quy trình cho mỗi con mèo:**

1. **Thiết kế nhân vật (ảnh):** tạo 10–20 bản bằng model ảnh (Midjourney, Flux, Kling, Seedance…), chọn 1. Mỗi mèo khác hẳn nhau về màu lông và dáng để người xem phân biệt ngay (vd cam, xám, đen trắng, tam thể).
2. **Character sheet:** từ ảnh đã chọn, tạo góc chính diện, 3/4, nghiêng. Lưu vào `assets/cats/<mèo>/ref/`. Từ đây mọi clip đều dùng ảnh tham chiếu này.
3. **Ảnh tư thế gốc (neutral pose):** mèo ngồi thẳng, nhìn camera, khung hình và ánh sáng cố định. Làm một ảnh gốc cho mỗi trang phục (chỉnh ảnh để mặc đồ, giữ nguyên tư thế).
4. **Tạo video (image-to-video):** frame đầu = frame cuối = ảnh tư thế gốc. Prompt chỉ mô tả chuyển động ("mèo nhún theo nhịp, giơ hai chân trước vẫy, quay lại tư thế ban đầu"). Camera cố định, không zoom.
5. **Chọn lọc:** tạo 3–5 bản mỗi clip, giữ 1. Loại bản bị biến dạng (chân thừa, mặt đổi), lệch màu, hoặc frame cuối không khớp frame đầu.
6. **Hậu kỳ bằng `miu-studio`:** cắt, chuẩn hóa kích thước và fps, kiểm tra loop, xuất WebM.
7. **Nạp vào manifest** (`config/cats.json`) và xem thử trong admin.

**Hai cách xử lý nền:**

- **MVP: mỗi mèo một ô riêng, giữ nền.** Tạo clip với cùng một phông (vd góc phòng màu riêng của đội). Overlay xếp 4 ô thành lưới 2×2 hoặc hàng ngang. Không cần tách nền, ít lỗi nhất.
- **Nâng cao: nền trong suốt.** Tạo trên nền trơn một màu rồi tách nền bằng model matting (vd RobustVideoMatting, BiRefNet). Lông mèo dễ bị viền xấu, cần thử kỹ; xuất WebM VP9 có alpha.

**Chuẩn clip:**

| Thuộc tính | Giá trị |
| --- | --- |
| Kích thước | 720×720 (ô vuông) |
| FPS | 30 |
| Độ dài | idle 4–6 giây (loop), dance 6–8 giây, sad 3–4 giây, eat/play/groom loop trong suốt hành động chăm (`care.actionSeconds`, 4 giây; clip placeholder dài 4 giây), levelup đúng `catClips.levelUpClipSeconds` (4 giây) |
| Định dạng | WebM VP9 (alpha nếu dùng nền trong suốt), không âm thanh |
| Dung lượng | Mục tiêu dưới 3 MB/clip |
| Tên file | `assets/cats/<catId>/<outfitId>/<state>.webm`; clip lên cấp mỗi mèo một file, dùng chung cho mọi trang phục: `assets/cats/<catId>/levelup.webm` |

Lệnh chuyển đổi mẫu (ô có nền):

```bash
ffmpeg -i raw/dance.mp4 -vf "crop=ih:ih,scale=720:720,fps=30" \
  -c:v libvpx-vp9 -b:v 0 -crf 32 -an assets/cats/1/default/dance.webm
```

**Manifest (`config/cats.json`):**

```json
{
  "cats": [
    {
      "id": 1,
      "name": "Miu Cam",
      "color": "#F59E0B",
      "outfits": [
        { "id": "default", "unlockLevel": 1, "border": "#F59E0B",
          "states": ["idle", "dance", "sad", "eat", "play", "groom"] },
        { "id": "outfit-a", "unlockLevel": 2, "border": "#CBD5E1", "states": ["idle", "dance", "sad"] },
        { "id": "outfit-b", "unlockLevel": 4, "border": "#FACC15", "states": ["idle", "dance", "sad"] },
        { "id": "outfit-c", "unlockLevel": 7,
          "border": ["#F59E0B", "#EC4899", "#8B5CF6", "#38BDF8"], "states": ["idle", "dance", "sad"] }
      ],
      "levelup": "assets/cats/1/levelup.webm"
    }
  ]
}
```

Manifest là nguồn duy nhất cho trình sinh clip placeholder, trình kiểm clip và việc tra đường dẫn clip trên overlay; `zod` kiểm nó lúc nạp:

- đủ 4 mèo, mã mèo không trùng;
- trang phục đầu tiên là `default` với `unlockLevel` 1, các trang phục sau xếp theo `unlockLevel` tăng dần, mã trang phục là slug chữ thường và không trùng;
- `border` là một màu hex, hoặc mảng từ 2 màu hex trở lên (viền gradient);
- trang phục nào cũng có clip idle, dance, sad; riêng `default` có thêm eat, play, groom;
- đường dẫn `levelup` đúng quy ước.

Mã `outfit-a`, `outfit-b`, `outfit-c` là tên tạm cho tới khi có thiết kế trang phục AI. Muốn mèo có trang phục cho cấp cao hơn: thêm một dòng vào `outfits` với `unlockLevel` lớn hơn và tạo ba clip idle, dance, sad.

**Lệnh `miu-studio` (chạy ở thư mục gốc, cần `ffmpeg` và `ffprobe`; đặt `FFMPEG_PATH`, `FFPROBE_PATH` nếu không có trong PATH):**

| Lệnh | Tác dụng |
| --- | --- |
| `pnpm studio:placeholders` | Sinh mọi clip placeholder theo `config/cats.json` (hiện 64 clip: 4 mèo × (`default` với idle, dance, sad, eat, play, groom + 3 trang phục với idle, dance, sad), cộng 4 clip lên cấp, dài đúng `catClips.levelUpClipSeconds` trong `config/stage.json`), 12 ảnh đạo cụ placeholder theo `config/items.json` (hình tròn màu theo nhóm kèm tên tiếng Việt của món, trên PNG 512×512 trong suốt), 2 ảnh hiệu ứng placeholder (con cá, mảnh pháo giấy) và mọi âm thanh placeholder theo `config/audio.json` (hiện 7: tiếng bíp ngắn cho từng SFX, kể cả `roomEvent`, và một đoạn nhạc loop đơn giản) |
| `pnpm studio:check` | Kiểm mọi clip manifest cần (mỗi trạng thái mà từng trang phục liệt kê, cộng clip lên cấp của từng mèo): có file, đúng 720×720, đúng 30 fps; clip lên cấp dài đúng `catClips.levelUpClipSeconds` (lệch tối đa 0,1 giây). Kiểm mọi ảnh đạo cụ (mỗi món đồ ăn, đồ chơi, chăm sóc) và mọi ảnh hiệu ứng: có file, là PNG, đúng 512×512, có kênh alpha. Báo tất cả lỗi một lượt (không dừng ở lỗi đầu tiên), thoát với mã lỗi nếu có; hết lỗi thì in "All 64 clips and 14 pictures pass." |

Clip, ảnh và âm thanh sinh ra không được commit (nằm trong `.gitignore`), nên máy mới clone về cần chạy `pnpm studio:placeholders` một lần.

**Kiểm tra tự động trong `miu-studio`:** đã có: đủ file theo manifest và `config/items.json`, clip đúng kích thước và fps, clip lên cấp đúng độ dài overlay phát, ảnh đúng PNG 512×512 có alpha (`pnpm studio:check`). Chưa kiểm màu sRGB và lề 8% của ảnh. Thêm khi có clip AI thật: frame đầu/cuối gần giống nhau (so sánh SSIM bằng ffmpeg), dung lượng dưới ngưỡng.

**Trước khi dùng thật:** đọc điều khoản của model bạn chọn xem gói đang dùng có cho phép sử dụng thương mại (live có nhận quà) không; gắn nhãn "Mèo do AI tạo" trên overlay.

**Trong lúc chờ clip thật:** dùng clip placeholder do `pnpm studio:placeholders` sinh bằng ffmpeg, để phát triển game không bị chặn. Mỗi clip 720×720, 30 fps, WebM VP9 không âm thanh: nền màu đội (giống cách MVP giữ nền, nên bố cục không đổi khi có clip thật), một hình tròn sáng hơn chuyển động theo trạng thái (idle bồng bềnh, dance nảy, sad rũ xuống, eat cúi đầu, play nhảy qua lại, groom lắc lư, levelup tỏa sáng), kèm tên mèo và tên trạng thái bằng tiếng Việt lấy từ file ngôn ngữ (`placeholderClip` trong `packages/shared/src/i18n/vi.ts`: Nghỉ, Nhảy, Buồn, Ăn, Chơi, Chải lông, Lên cấp), vì người xem thấy chữ này trên clip. Để phân biệt trang phục, hình tròn có vòng viền theo màu `border` của trang phục, và clip của trang phục mở khóa có thêm dòng thứ ba "Đồ cấp N". Clip lên cấp dài đúng `catClips.levelUpClipSeconds`.

## 8. Setup máy Mac từng bước

Máy cần Apple Silicon (M1 trở lên) để chạy TikTok LIVE Studio bản Mac; RAM 16 GB trở lên là thoải mái khi vừa live vừa chạy overlay.

**Bước 1 — Công cụ dòng lệnh:**

```bash
xcode-select --install
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
brew install git ffmpeg fnm
fnm install 22 && fnm default 22
corepack enable && corepack prepare pnpm@latest --activate
node -v && pnpm -v && ffmpeg -version | head -1   # kiểm tra
```

**Bước 2 — Ứng dụng:**

- [ ] VS Code (kèm extension ESLint, Prettier)
- [ ] TikTok LIVE Studio bản macOS Apple Silicon, tải từ trang chính thức `tiktok.com/studio/download`
- [ ] OBS Studio (dự phòng nếu LIVE Studio lỗi): `brew install --cask obs`
- [ ] DB Browser for SQLite để xem dữ liệu: `brew install --cask db-browser-for-sqlite`
- [ ] Google Chrome để mở overlay/admin khi dev (Chromium hỗ trợ WebM có alpha)
- [ ] Tài khoản công cụ tạo ảnh và video AI (gói thấp nhất hoặc dùng thử)

**Bước 3 — Tạo project và biến môi trường:**

```bash
mkdir miu-arena && cd miu-arena && git init
# tạo cấu trúc như mục 4, rồi:
pnpm install
cp .env.example .env
```

```bash
# .env
BRIDGE_MODE=mock                   # mock | tiktok
TIKTOK_USERNAME=ten_kenh           # kênh cần đọc, bắt buộc khi BRIDGE_MODE=tiktok; có @ hay không đều được
SIGN_API_KEY=                      # không bắt buộc: key Euler Stream chỉ nâng giới hạn ký
CORE_PORT=4000
DB_PATH=./data/miu.db
RECORD_LIVE=0                      # 1: ghi mọi sự kiện live vào data/recordings/*.jsonl
REPLAY_FILE=                       # chỉ chế độ mock: phát lại một bản ghi khi khởi động (đường dẫn tính từ thư mục gốc)
REPLAY_SPEED=1                     # phát lại nhanh gấp bao nhiêu lần (vd 5)
```

**Bước 4 — Chạy thử không cần live:**

1. Lần đầu sau khi clone: `pnpm studio:placeholders` để sinh clip mèo, ảnh đạo cụ, ảnh hiệu ứng và âm thanh placeholder (cần ffmpeg). Rồi `pnpm dev` → core, stage, admin cùng chạy.
2. Mở `localhost:5174` (admin), bấm "+20 viewers" (người xem giả vào đội ngẫu nhiên), thử "Comment". Khung quà: chọn một quà đã cấu hình hoặc "Unknown gift" kèm số kim cương, số lần lặp, người tặng (trong một đội hoặc chưa có đội), rồi bấm "Gift"; bấm "Mưa quà" để 30 người xem giả cùng tặng quà ngẫu nhiên.
3. Chạy thử một phiên: bấm Start, rồi Next round; tick "Answer every round" để người xem giả tự trả lời mỗi vòng (khoảng 60% đúng), hoặc bấm "Viewers answer" từng vòng. Các vòng tự chuyển tiếp; bấm End để tính và lưu EXP.
4. Mở `localhost:5173` (stage) ở cửa sổ 9:16 để xem overlay phản ứng; click một lần vào trang để Chrome cho phát nhạc và SFX. Thêm `?guides=1` để thấy vùng TikTok che, `?debug=1` để xem sự kiện live (mục 6).
5. Khi ổn, đổi `BRIDGE_MODE=tiktok` và đặt `TIKTOK_USERNAME` là một kênh đang live bất kỳ để thử với dữ liệu thật (chỉ đọc); admin phải báo bridge "đã kết nối". Thêm `RECORD_LIVE=1` để ghi lại live đó, rồi phát lại bằng `BRIDGE_MODE=mock REPLAY_FILE=data/recordings/live-….jsonl REPLAY_SPEED=5` để thử tải mà không cần ai live (mục 5).

**Bước 5 — Cấu hình TikTok LIVE Studio:**

1. Đăng nhập acc phụ (đã đủ điều kiện live).
2. Chọn khung dọc 9:16, độ phân giải 1080×1920.
3. Thêm nguồn Link/Browser: `http://localhost:4000/stage`, kích thước 1080×1920, đặt làm lớp nền.
4. Không thêm camera và micro. Âm thanh chỉ gồm nhạc nền và SFX phát từ overlay (bật âm thanh của nguồn Browser). Nếu admin báo overlay bị chặn âm thanh, chọn Interact (hoặc click) vào nguồn Browser một lần.
5. Overlay đã giữ mọi chữ trong vùng an toàn (mục 6), tránh phần giao diện TikTok che (thông tin chủ live, cột nút bên phải, khung comment). Xem thử một lần; nếu chữ vẫn bị che thì chỉnh lề `layout.safeArea` và các vùng trong `config/stage.json`, kiểm lại bằng `localhost:5173/?guides=1`. Không thêm tham số dev nào vào địa chỉ live.
6. Phát thử với chế độ xem trước rồi mới Go LIVE.

Dự phòng OBS: canvas 1080×1920, Browser Source cùng địa chỉ, dán Server URL + Stream Key mới lấy từ TikTok vào Settings → Stream → Custom (key đổi mỗi lần live).

**Bước 6 — Thiết lập máy khi live:**

- Giữ máy thức: `caffeinate -dimsu` trong một cửa sổ Terminal riêng, cắm sạc.
- Bật Không làm phiền, tắt thông báo và ứng dụng không cần thiết.
- Mạng: ưu tiên dây LAN; tốc độ upload ổn định từ 10 Mbps.

## 9. Chi phí, lộ trình, checklist và rủi ro

Tổng chi phí bản đầu khoảng 0,5–3 triệu đồng (ước tính), phần lớn là credit AI tạo mèo; phần mềm đều miễn phí.

| Khoản | Ước tính | Ghi chú |
| --- | --- | --- |
| LIVE Studio, OBS, Node, SQLite, ffmpeg | 0đ | Mã nguồn mở hoặc miễn phí |
| Credit AI ảnh + video (khoảng 64 clip, tạo lại 3–5 lần) | 0,5–2 triệu, 1–2 tháng | Kiểm tra giá credit thực tế trên trang nhà cung cấp |
| AI sinh ngân hàng câu hỏi | Dưới 100 nghìn | Sinh một lần vài trăm câu, duyệt tay |
| Nhạc nền, SFX có license | 0–500 nghìn/tháng | Nguồn miễn phí cho thương mại hoặc thư viện trả phí |
| Sign API key (Euler Stream) cho thư viện đọc live | 0đ (không key, hoặc gói miễn phí có key); gói trả phí từ 50 USD/tháng | Không bắt buộc; chỉ cần khi chạm giới hạn ký (gói miễn phí có key: khoảng 1.500 lượt ký và 100 phòng mỗi ngày) |
| Server/VPS | 0đ | Chưa cần, mọi thứ chạy trên Mac |

**Lộ trình (khoảng 8–10 tuần, làm buổi tối):**

1. **Tuần 1 — Nền móng (đã xong):** monorepo, core + WS, bridge mock, admin gửi sự kiện giả. Xong khi: bấm nút admin thấy log trên stage.
2. **Tuần 2 — Game loop (đã xong):** state machine, vào đội, quiz, chấm điểm, SQLite, test Vitest cho điểm. Xong khi: chạy trọn 10 vòng bằng mock.
3. **Tuần 3 — Overlay (đã xong phần code, còn bước xem thử trong LIVE Studio):** bố cục A trong vùng an toàn, 4 ô mèo phát clip placeholder (`<video>` DOM), câu hỏi, vòng đếm ngược, bảng xếp hạng, tổng kết, dải toast, nền sân khấu, nhạc nền và SFX kèm điều khiển trong admin, `miu-studio` sinh và kiểm clip. Xong khi: mọi trạng thái nằm trong vùng an toàn, không chồng nhau ở 1080×1920 (bật `?guides=1`), và xem một lần trong LIVE Studio hoặc OBS thấy overlay, nghe được nhạc nền và SFX.
4. **Tuần 4 — Quà, trang phục theo cấp, bridge thật (đã xong phần code, còn bước bạn thử bridge thật):** quà thành vật phẩm (bảng `gifts`, `config/items.json`, `config/gifts.json`, quà lạ theo bậc kim cương, sự kiện cả phòng), hàng đợi hành động chăm cho từng mèo, toast cảm ơn xoay vòng; trang phục mở khóa ở cấp 2, 4, 7 với viền ô riêng, công thức level mới 70 × n^1,55; bridge TikTok chỉ đọc với kết nối lại và trạng thái trong admin; ghi và phát lại live; khung giả lập quà và "Mưa quà" trong admin; placeholder cho mọi trang phục và clip chăm. Xong khi: một phiên mock có quà mọi nhóm, "Mưa quà" và sự kiện cả phòng chạy đúng luật hàng đợi, mèo lên cấp mặc trang phục mới; phát lại một live đông ở tốc độ 5× mà mỗi sự kiện core xử lý dưới 50 ms và stage không lệch `seq`; bridge thật đọc live của một kênh khác trong 15 phút (comment, quà, like, follow, số người xem đều đến, admin báo "đã kết nối", rút mạng thì bridge tự kết nối lại).
5. **Tuần 5 — Chăm mèo gọn (đã xong phần code):** ảnh đạo cụ ở góc khung clip khi mèo làm hành động chăm, hiệu ứng trên nền sân khấu cho sự kiện cả phòng (`fishRain`, `buffet`, `disco`) kèm SFX `roomEvent`, hai lớp PixiJS, "Sen chính" ở màn chờ và màn tổng kết (2 trang, đổi mỗi 8 giây), `miu-studio` sinh và kiểm ảnh đạo cụ, ảnh hiệu ứng, migration `0005_drop_cat_needs` xóa ba cột `full`, `fun`, `clean`. Ảnh đạo cụ và ảnh hiệu ứng AI thật vẫn chưa có (đang dùng placeholder). Thanh No/Vui/Sạch, like thành vuốt ve, sổ thực đơn và bảng "Đại gia của mèo" đã bỏ (mục 1). Không còn tuần code nào cho phần chăm mèo sau tuần 5. Xong khi: một phiên mock có quà đủ 3 nhóm × 4 bậc và mỗi hành động chăm hiện đúng ảnh món (cả 12 món đều gửi được từ khung giả lập quà trong admin: 11 quà đã biết, trong đó 3 quà mới thêm cho tháp cào móng, tắm bọt và spa, cùng quà lạ cho đồ ăn theo bậc; danh sách quà vẫn là đoán, mục 2); cả 3 sự kiện cả phòng chạy đúng hiệu ứng và có tiếng; sau vài vòng có người đúng, màn chờ và màn tổng kết hiện đúng Sen chính của 4 mèo và chuyển trang đúng; ảnh chụp 1080×1920 không có chữ hay thông tin nào tràn khỏi vùng an toàn và không có gì vẽ đè lên chữ hay ô mèo (hiệu ứng sự kiện cả phòng cố ý phủ cả sân khấu phía sau panel và ô mèo, mục 6); migration xóa ba cột chạy được trên bản sao `data/miu.db`.
6. **Song song tuần 1–8 — Mèo AI + nuôi acc phụ:** thiết kế 4 mèo và 3 trang phục mỗi mèo, làm 64 clip và ảnh đạo cụ; đăng video ngắn mèo nhảy để kéo follow.
7. **Khi acc phụ đủ điều kiện — Live thử:** 3–5 buổi, mỗi buổi 60–90 phút; xem lại bảng `answers`, `gifts` để chỉnh điểm và thời gian vòng.

**Checklist trước mỗi buổi live:**

- [ ] `pnpm start` chạy, admin báo bridge "đã kết nối" sau khi bấm Go LIVE
- [ ] Overlay hiện đúng trong LIVE Studio (địa chỉ `localhost:4000/stage`, không tham số dev), nghe được nhạc nền và SFX; admin không có cảnh báo bị chặn âm thanh
- [ ] `pnpm studio:check` báo đủ clip và ảnh
- [ ] Ngân hàng còn ít nhất 60 câu chưa dùng trong 7 ngày qua
- [ ] `caffeinate` đang chạy, Không làm phiền đang bật, cắm sạc
- [ ] Nhãn "Mèo do AI tạo" hiển thị
- [ ] Bạn trông máy qua admin đến hết buổi; kết thúc bằng nút End để lưu EXP

**Rủi ro và cách xử lý:**

| Rủi ro | Ảnh hưởng | Cách xử lý |
| --- | --- | --- |
| Thư viện đọc live hỏng khi TikTok đổi | Game không nhận comment/quà | Bridge là adapter riêng (`tiktok.ts`), thư viện ghim ở 2.6.0; cập nhật bản mới hoặc đổi sang bản Python; bridge tự kết nối lại, admin hiện trạng thái và nút "Kết nối lại"; tạm chơi bằng tay |
| Giấy phép AGPL-3.0 của `tiktok-live-connector` (và `tiktok-live-proto`) | AGPL buộc công bố mã nguồn khi phân phối phần mềm hoặc cho người khác dùng nó qua mạng; đóng mã dự án sẽ vướng giấy phép | Chấp nhận được khi repo công khai và chạy local. Nếu điều đó thay đổi, chỉ cần thay thư viện trong `tiktok.ts`, game không đổi |
| Hết lượt ký của Euler Stream | Bridge không kết nối được | Số lần kết nối lại có giới hạn (`maxReconnectAttempts`); thêm `SIGN_API_KEY` để nâng giới hạn |
| Toast xếp hàng quá dài khi live đông | Dòng cảm ơn quà, follow hiện trễ hoặc bị bỏ | Tối đa 6 toast chờ (`toasts.maxQueued`), quá thì bỏ toast cảm ơn quà hoặc follow cũ nhất (mục 6); toast vào đội, lên cấp không bao giờ bị bỏ. Chỉnh số này sau khi thử với bản ghi live thật |
| Live không người lên hình, không giọng nói bị xếp là nội dung tĩnh hoặc không người trông | Mất tính năng LIVE, giảm đề xuất | Rủi ro cao nhất của dự án. Màn hình luôn thay đổi theo comment và quà; câu hỏi không lặp trong 7 ngày; bạn trông máy qua admin; không xin quà máy móc, không phần thưởng bằng tiền |
| Clip AI không đồng nhất giữa các lần tạo | Mèo trông khác nhau, chuyển clip giật | Character sheet + ảnh tư thế gốc; tạo dư và lọc; kiểm tra SSIM |
| Nhạc hoặc hình vi phạm bản quyền | Live bị tắt tiếng hoặc ngắt | Chỉ dùng asset tự tạo và nhạc có license; bị cảnh báo giữa live thì tắt nhạc nền ngay bằng công tắc trong admin (SFX vẫn phát) |
| Spam comment, từ ngữ xấu trên overlay | Hình ảnh kênh | Lọc từ cấm trước khi hiện nickname/nội dung; giới hạn tần suất mỗi người |
| Mac nóng hoặc giật khi live lâu | Rớt khung hình | Clip 720px, overlay giới hạn 60 fps, tắt ứng dụng khác, kê máy thoáng |

**Nguồn tham khảo (đọc ngày 02–03/12/2026, riêng Euler Stream đọc ngày 22/12/2026):**

- [Quy tắc TikTok LIVE cấm tương tác bằng giọng AI/ghi âm](https://www.socialmediatoday.com/news/tiktok-bans-ai-generated-voices-in-shopping-livestreams/822977/)
- [Nội dung LIVE tĩnh, không người trông, lặp lại bị xem là chất lượng thấp](https://streamer.guide/guides/tiktok-live-rules)
- [TikTok LIVE Studio có bản macOS](https://blog.tikfinity.com/?p=15106)
- [tiktok-live-connector trên npm](https://npmjs.com/package/tiktok-live-connector)
- [Bảng giá Euler Stream (máy chủ ký của tiktok-live-connector)](https://www.eulerstream.com/pricing)
- [Stream key TikTok đổi mỗi lần live khi dùng OBS](https://obs-versions.com/blog/obs-tiktok-live-streaming-guide)
