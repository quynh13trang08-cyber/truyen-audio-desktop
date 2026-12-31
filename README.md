# Truyện Audio Desktop 1.6.0 · Tải truyện theo mục lục

[Hướng dẫn sử dụng](BAT-DAU-NHANH.md)

- Nhận diện một bộ từ đường dẫn, chọn khoảng theo thứ tự mục, tải tuần tự, báo chương trùng và thiếu, lưu từng chương hoàn thành vào thư mục tạm trước khi gộp. Sau khi gộp, mục cập nhật giữ chương đã sửa và chỉ bổ sung các đường dẫn chưa có. Nếu không đối chiếu được mục lục cũ, ứng dụng dừng để tránh ghi nhầm.
- Dịch Tiếng Hoa và Sáng Tác Việt dùng cửa sổ trình duyệt riêng, không có cầu nối tới thư viện. Việc đọc phụ thuộc nội dung do website hiển thị. Không tự vượt xác minh, đăng nhập hay khóa nội dung. Các nguồn HTML có quy tắc riêng gồm Trúc Lâm Truyện, Wikisource tiếng Việt, Hang Truyện Chữ, Sách Hay Online và Truyện HH3D. Một số trang cần đường dẫn chương hoặc mục lục đầy đủ.
- Giới hạn mỗi lượt gồm 20.000 liên kết, 200 trang mục lục, 36 × 1.048.576 ký tự khi ghép bộ và giới hạn tổng thể của thư viện. Lượt tải dở lưu riêng theo hồ sơ Windows. Nên sao lưu ZIP trước khi cập nhật.
- Chạy `npm test`. Kiểm tra mạng tùy chọn trong hồ sơ Windows tạm bằng biến `TA_LIVE_BOOKS=1` khi đóng gói hoặc dấu `[verify-book-sites]` trong thông điệp commit chạy CI. Kiểm tra đọc mục lục và tối đa một chương công khai mỗi nguồn, chỉ ghi số liệu, không chia sẻ văn bản trong nhật ký. Kết quả truy cập web được báo riêng, không tính vào số bài kiểm thử tự động đạt.

## Truyện Audio Desktop 1.5.5 · Thư viện và mốc nghe

[Hướng dẫn Windows x64](BAT-DAU-NHANH.md)

- Bản này giữ các giọng và cách tạo âm thanh của 1.5.4. Mục tiêu là sửa lỗi lưu thư viện, nhập truyện, sửa văn bản và điều hướng.
- Chỉ xác nhận thêm, xóa, sửa, hoàn tác hoặc bổ sung khi đã ghi được xuống đĩa. Thao tác thất bại giữ bản vừa nhập để thử lại. Khi chưa lưu được cài đặt, màn hình hiển thị cảnh báo và nút thử lại.
- Lưu mốc nghe khoảng 15 giây một lần vào tệp nhỏ gắn với phiên bản thư viện. Chỉ xem chương sẽ giữ nguyên mốc nghe. Lưu đầy đủ trước khi xuất và khi đóng ứng dụng.
- Khôi phục ZIP ngay khi không mở được thư viện. Có thể gộp hoặc thay thế khi đã có truyện. Trước khi thay đổi, thư mục recovery giữ bản độc lập với tệp .bak. Các bản này chiếm thêm dung lượng cho đến khi người dùng tự dọn.
- Nhập UTF-8, UTF-16 LE/BE, chọn Windows-1258 thủ công. Xem trước văn bản và thay đổi từng chương. Sắp chương trong từng quyển, nhớ vị trí nghe và cập nhật hàng đợi sau khi sửa. Khi thiếu tiêu đề quyển, hiển thị cảnh báo trước khi thêm vào quyển cuối.
- Giới hạn lịch sử mỗi truyện tối đa 30 lần và 16 × 1.048.576 ký tự nội dung cũ, có thể ít hơn khi thư viện gần đầy. Có nút dọn riêng cho truyện đang mở.
- Khi đọc hết một phần TXT, ứng dụng ưu tiên hẹn giờ, sau đó đến hàng đợi, sau đó mới tự chuyển sang phần kế tiếp cùng bộ nếu được bật.
- Thử kết nối Google bằng giọng được chọn, bỏ qua bộ nhớ đệm. Bổ sung nhận dạng vùng nội dung Sáng Tác Việt nếu trang trả sẵn văn bản. Với nội dung dựng bằng JavaScript, có thể dán văn bản và lưu URL.
- Kiểm thử Windows dùng hồ sơ tạm, truyện tự tạo, tệp UTF-16 và bản sao ZIP. Không đăng nhập Google hoặc sử dụng thư viện cá nhân.

## Ghi chú phiên bản trước

## Truyện Audio Desktop 1.5.4 · Đọc truyện liên tục bằng giọng nữ

[Hướng dẫn cho Windows x64](BAT-DAU-NHANH.md)

- Lần đầu mở bản mới, ứng dụng chọn Ngọc Lan tông sáng. Độ cao tăng một nửa cung từ bản nữ tự nhiên, có bù thời lượng. Người nghe có thể đổi giữa bốn giọng nữ và năm lựa chọn mà vẫn dùng một mô hình. Windows và Google vẫn có trong danh sách bộ đọc.
- Bộ đọc ngoại tuyến tách câu, giữ các mốc chương và dùng từng phần tử âm thanh riêng. Khi thiếu tín hiệu kết thúc, ứng dụng kiểm tra tiến độ để chuyển đoạn. Nếu phát lỗi, ứng dụng thử lại một lần tại vị trí đang nghe. Hẹn giờ, hàng đợi và lựa chọn tự chuyển chương vẫn có hiệu lực.
- Kiểm tra trên Windows gồm phát hết hai chương, tạm dừng, phát tiếp, giả lập RAM thấp, bỏ sự kiện kết thúc đầu tiên và thử hẹn giờ dừng đúng cuối chương. Chạy trước và sau đóng gói với hồ sơ trống.
- Đóng gói bằng Node.js 22, Python 3.12 hoặc 3.13 và tar.exe. Chạy `npm install` rồi `npm run dist:win`. Công cụ chuyển đổi chỉ dùng khi đóng gói. Bộ cài bao gồm mô hình INT8 và bốn giọng nữ, xem [nguồn](VOICE-NOTICES.txt).
- Các ghi chú bên dưới mô tả phiên bản cũ.

## Truyện Audio Desktop 1.5.3 · Giọng AI Việt trên CPU

[Hướng dẫn sử dụng trên Windows x64](BAT-DAU-NHANH.md)

- AI Việt offline dùng mô hình Piper VAIS-1000 INT8, sherpa-onnx 2.0.4, từ điển và bộ chuẩn hóa tiếng Việt. Xem [nguồn và giấy phép](VOICE-NOTICES.txt). Giọng kèm sẵn trong cả Setup và Portable.
- Mô hình chỉ nạp khi nghe thử hoặc phát. Một tiến trình riêng, một luồng suy luận CPU. Khi đủ bộ nhớ, ứng dụng chuẩn bị tối đa một đoạn kế tiếp trong cùng chương. Dưới 384 MiB khả dụng, ứng dụng bỏ qua việc tạo trước. Tiến trình được thu hồi sau 25 giây không có yêu cầu hoặc khi đổi khỏi bộ đọc AI Việt.
- Mẫu kiểm tra đo thời gian tạo giọng và lượng RAM tiến trình giọng đọc đang dùng. Tốc độ thực tế phụ thuộc CPU, dung lượng bộ nhớ khả dụng và độ dài câu. Không cần Drive, Python hay kết nối mạng để dùng giọng kèm sẵn.
- Ứng dụng giữ bộ đọc do người dùng chọn. Bấm sửa sẽ dừng phát để tránh sửa nhầm khi hàng đợi chuyển truyện. Giữ tạm dừng khi tua, dừng ở cuối thay vì lặp và ưu tiên đúng vị trí khi có hai chương trùng tên.
- Máy đóng gói cần Windows x64, Node.js 22, npm, tar.exe và mạng để tải các gói. Chạy `npm install` rồi `npm run dist:win`. Quy trình xác minh SHA-256 của ba tệp giọng trước khi giải nén và chạy kiểm tra Electron với hồ sơ tạm trên bản đóng gói. Không đưa kho giọng hay dữ liệu người nghe vào Git.

## Truyện Audio Desktop 1.5.2 – nguồn Dịch Tiếng Hoa và Sáng Tác Việt

- Dịch Tiếng Hoa: đường dẫn chương dạng /truyen/<mã truyện>/<mã chương>; ưu tiên hai nhóm điều hướng trước/sau đã quan sát từ trang công khai, bỏ dòng điều khiển cập nhật nội dung, ưu tiên tiêu đề chương. Nếu không nhận diện được, thử vùng nội dung như 1.5.1.
- Sáng Tác Việt: nhận diện domain, hướng dẫn dùng URL chương; vẫn dùng bộ trích xuất chung. Chưa xác minh được HTML của chương mẫu nên không có selector riêng đã xác thực.
- Nhập thủ công ngay trong tab URL: dán văn bản đã sao chép hợp lệ, xem trước, sửa và giữ URL nguồn. Không tự vượt đăng nhập, paywall hoặc chống bot.
- Từ chối link trang chủ/mục lục dạng đã nhận diện, thêm kiểm thử HTML giả lập. Chưa kiểm chứng trích xuất trực tiếp bằng EXE trên hai nguồn.

## Truyện Audio Desktop 1.5.1 – nhập website linh hoạt

- Tự động: ưu tiên các vùng nội dung chương thường gặp (#chapter-c, #chapter-content, .chapter-content, .reading-content...) rồi thử phương pháp hai cụm điều hướng. Không lấy toàn bộ trang khi không nhận diện được chương.
- Chính xác: giữ nguyên cơ chế hai cụm điều hướng của 1.4.7.
- Thủ công: nhập CSS selector chọn một vùng chương cụ thể. Xem trước toàn bộ nội dung, chỉnh sửa, lưu URL nguồn và phương pháp nhận diện hiển thị trước khi lưu.
- Giới hạn dữ liệu HTTP 8 MiB khi đọc, timeout 25 giây, hỗ trợ charset khai báo, kiểm tra địa chỉ DNS/IP công khai ở mỗi lần chuyển hướng (kiểm tra trước khi fetch, không phải DNS pinning). Không vượt đăng nhập, chống bot hay paywall; không thu thập nhiều chương tự động.
- Kiểm thử HTML mẫu cho các kiểu nhận diện, lọc nội dung, từ chối trang không rõ ràng. Chưa kiểm tra website thật; các website tải JavaScript cần dùng chức năng dán văn bản.

## Truyện Audio Desktop 1.5.0 – nâng cấp độ ổn định

- Lưu thư viện theo hàng đợi; ghi tệp tạm rồi thay thế, giữ bản trước tại library.json.bak. Nếu file chính lỗi, thử phục hồi bản dự phòng, không tự ghi đè bằng thư viện trống. Khi lưu sau phục hồi, bản lỗi được giữ riêng.
- Lưu tiến độ khi phát liên tục mỗi khoảng 15 giây và yêu cầu lưu trước khi đóng ứng dụng. Chỉ cho một phiên ứng dụng chạy đồng thời.
- Giảm việc đếm lại số từ khi tìm kiếm; chia đoạn phát theo ranh giới chương bằng con trỏ tuần tự. Chặn callback giọng Windows cũ sau khi đổi đoạn.
- Google TTS: timeout 30 giây cho yêu cầu Google, cache audio giới hạn 512 MiB; lỗi cache không làm hỏng phát audio.
- Cài đặt có nút Khôi phục từ ZIP (PC): chỉ hỗ trợ ZIP backup.json do app Desktop xuất, kiểm tra kích thước/CRC, hỏi xác nhận trước khi thay thế và giữ bản thư viện trước đó. Không nhập audio hoặc OAuth.
- Build Windows gồm Setup EXE và Portable EXE. Portable dùng cùng thư mục dữ liệu người dùng Windows; không mang dữ liệu theo file EXE.
- npm test tự chạy trước đóng gói. Cần kiểm thử giao diện trên Windows sau khi CI thành công. SQLite và đồng bộ Android chưa thuộc bản này.

## Tài liệu phiên bản 1.4.7 (tham khảo)

Ứng dụng Electron nghe truyện văn bản trên Windows. Thư viện lưu cục bộ trên máy; không yêu cầu máy chủ riêng, đồng bộ Wi-Fi hay dịch vụ Cloud để dùng các chức năng cơ bản.

## Chức năng trong bản 1.4.7 thử nghiệm

- Nhập truyện từ TXT/MD/TEXT, dán văn bản hoặc nhập từ URL website công khai. Khi tạo truyện mới từ một file TXT dài, ứng dụng tự chia thành nhiều truyện riêng, mục tiêu khoảng 55.000 từ và giới hạn thông thường 50.000–60.000 từ mỗi phần. Trong luồng chọn TXT hiện có, vẫn có thể chọn **Tạo truyện mới** hoặc **Bổ sung chương vào truyện có sẵn**.
- Khi bổ sung chương: chọn truyện đích, xem trước số chương mới/trùng/thay thế; mặc định giữ chương cũ và bỏ qua chương trùng. Có thể chọn thay chương cũ nếu cùng tên nhưng nội dung khác. Các chương có tiêu đề đánh số được tự sắp xếp theo số chương; nếu file không có tiêu đề chương nhận diện được, app nối nguyên khối và cảnh báo rằng không thể kiểm tra trùng.
- Khi tự chia TXT: ưu tiên cắt giữa các chương; nếu một chương quá lớn thì tìm ranh giới đoạn văn, cuối cùng mới cắt ở khoảng trắng. Mỗi phần trở thành một truyện độc lập trong thư viện, có tên “Tên truyện - Phần 01...” và tiến độ riêng. File TXT nguồn không bị ghi đè. Với tổng số từ nằm sát ngưỡng khiến không thể chia mọi phần đúng tuyệt đối 50.000–60.000 từ, ứng dụng chọn phương án có độ lệch nhỏ hơn; vì vậy một phần có thể hơi vượt ngưỡng hoặc các phần có thể hơi thấp hơn ngưỡng.
- Chế độ **Bổ sung chương vào truyện có sẵn** không tự chia file; luồng này giữ nguyên hành vi trước đây.
- Khi nhập URL, ứng dụng tìm hai cụm điều hướng lặp lại theo thứ tự **Chương trước → Mục lục → Chương sau**. Chỉ lấy phần DOM nằm sau cụm đầu tiên và trước cụm thứ hai; các nội dung nằm ngoài hai mốc không được lấy. Nếu không tìm đủ hai cụm hoặc phần ở giữa quá ngắn, ứng dụng báo lỗi, tuyệt đối không chuyển sang lấy toàn trang.
- Đọc bằng giọng Windows có sẵn hoặc Google Cloud TTS (Google Standard / Chirp 3 HD).
- Tốc độ đọc 0.6×–2.5×; lưu mức tốc độ đã chọn.
- Nhảy chương, tua tương đối, lưu tiến độ và tự chuyển chương sau 2 giây.
- Chỉnh sửa toàn bộ truyện hoặc riêng từng đoạn văn.
- Tìm và thay thế không phân biệt hoa/thường trên toàn bộ truyện hoặc chương đang chọn; có xem trước số vị trí bị ảnh hưởng.
- Từ điển thay thế hỗ trợ thêm/sửa/xóa nhiều quy tắc; tự áp dụng cho truyện mới và có thể xem trước số vị trí rồi áp dụng tất cả quy tắc cho truyện đang mở.
- Lưu lịch sử chỉnh sửa tối đa 30 bước cho mỗi truyện và hỗ trợ hoàn tác.
- Xuất bản sao lưu ZIP cục bộ, gồm `backup.json` chứa thư viện, nội dung, lịch sử sửa, cài đặt và quy tắc thay thế. ZIP không chứa file audio/cache.
- Xuất TXT mã hóa UTF-8: mỗi truyện một file (mặc định) hoặc gộp toàn bộ thư viện; nội dung lấy từ bản đã chỉnh sửa và giữ nguyên các tiêu đề chương có trong văn bản.
- Luồng nghe theo ba bước: chọn truyện trong thư viện → xem danh sách chương → chọn chương để xem nội dung; nhấn Phát khi sẵn sàng. Có nút tiếp tục từ vị trí nghe đã lưu.
- Danh sách chương riêng có tìm kiếm theo tên/số chương; màn hình nghe chỉ hiển thị nội dung của chương đang chọn/đang phát.
- Trình phát thông minh: lùi khoảng 10 giây, tiến khoảng 30 giây, hẹn giờ dừng sau 15/30/60 phút hoặc khi hết chương. Với giọng Windows, tua theo ước lượng ký tự/giây vì SpeechSynthesis không cung cấp timeline chuẩn; Google TTS tua theo thời lượng audio.
- Hàng đợi phát: thêm chương từ danh sách chương, đổi thứ tự lên/xuống, bỏ từng chương hoặc xóa toàn bộ. Chương trong hàng đợi được ưu tiên phát sau khi chương hiện tại kết thúc; hàng đợi được lưu cục bộ để mở lại app vẫn còn.
- Vị trí nghe được lưu vào dữ liệu truyện; tốc độ đọc đã chọn được lưu trong cài đặt và dùng tiếp khi chuyển chương/truyện.
- Giao diện tối/sáng và chế độ nghe tập trung.

## Lưu ý khi nhập website

- Trang cần công khai và trả về HTML có thể đọc. Trang yêu cầu đăng nhập, chống bot hoặc dựng nội dung hoàn toàn bằng JavaScript có thể không lấy được.
- Trang phải có hai cụm liên kết nhận diện được theo thứ tự **Chương trước – Mục lục – Chương sau**: một cụm ở trước nội dung chương và một cụm ở sau nội dung chương.
- App chỉ trích xuất phần nằm giữa hai cụm đó. Nếu tên liên kết của website khác cách gọi trên hoặc website không có đủ hai cụm, app sẽ báo không nhận diện được; không lấy toàn trang làm phương án dự phòng.
- Vẫn cần thử trên các website bạn thường đọc để điều chỉnh cách nhận diện tên liên kết nếu website dùng nhãn khác.

## Tạo file cài đặt Windows bằng GitHub Actions

1. Giải nén thư mục `TruyenAudioDesktop` và đưa toàn bộ nội dung vào repository GitHub riêng (có thể để Private).
2. Giữ thư mục ẩn `.github/workflows` và file `package.json` ở thư mục gốc.
3. Mở tab **Actions** → workflow **Build Truyen Audio for Windows** → **Run workflow**, hoặc đẩy commit lên `main`/`master` để workflow tự chạy.
4. Khi build thành công, tải artifact `Truyen-Audio-Windows-Installer`, giải nén và chạy `Truyen-Audio-Setup-1.5.3.exe`.
5. Workflow cài các dependency trong `package.json`, kiểm tra cú pháp JavaScript rồi đóng gói NSIS.

## Chạy thử khi có Node.js

Yêu cầu Node.js 22 trở lên và kết nối Internet trong lần cài thư viện:

```bash
npm install
npm run voice:prepare
npm start
```

Tạo bộ cài Windows trên Windows:

```bash
npm run dist:win
```

## Dữ liệu và sao lưu

Ứng dụng lưu `library.json`, thông tin xác thực Google đã mã hóa và bộ nhớ đệm âm thanh trong thư mục dữ liệu riêng của Truyện Audio dưới hồ sơ người dùng Windows (`app.getPath('userData')`). Dùng **Cài đặt → Xuất dữ liệu** để tạo ZIP (khôi phục trên Android) và/hoặc TXT (đọc, lưu trữ). Khi chọn TXT, có thể xuất mỗi truyện thành một file hoặc gộp tất cả truyện. Nội dung TXT là bản đang lưu trong thư viện sau chỉnh sửa, UTF-8; không kèm audio.

Bản 1.5.0 hỗ trợ khôi phục ZIP do bản PC xuất; chưa có đồng bộ Wi-Fi hoặc đồng bộ Cloud tự động. Tích hợp Google Drive API có thể bổ sung sau khi app ổn định.

## Google Text-to-Speech

- **Windows**: dùng giọng hệ thống, có thể hoạt động offline.
- **Google truyền thống**: Google Cloud Standard.
- **Google AI**: Google Cloud Chirp 3 HD.

Kết nối Google TTS cần một Google Cloud project, bật Cloud Text-to-Speech API và OAuth Client ID loại Desktop. Google Cloud có thể yêu cầu billing; hãy kiểm tra hạn mức và giá hiện hành trước khi dùng dài ngày. Nội dung truyện được gửi tới Google khi chọn bộ đọc Google.

## Trạng thái kiểm tra của gói nguồn 1.4.7 thử nghiệm

- Đã chạy `node --check` cho `src/main.js`, `src/preload.js`, `src/renderer.js` và `src/player-utils.js`.
- Đã chạy `npm test`: 22 bài kiểm thử đạt, gồm xuất TXT, nhập/bổ sung chương, chia một TXT lớn thành nhiều truyện, bảo toàn toàn bộ ký tự/thứ tự, chọn ranh giới chương/đoạn, tiện ích xác định chương, ước lượng tua, chuẩn hóa hàng đợi và tua trong đoạn Google TTS.
- Đã tạo ZIP mẫu bằng hàm đóng gói của ứng dụng và kiểm tra thành công bằng Python `zipfile`.
- Đã kiểm tra cú pháp JavaScript bằng `node --check` cho các tệp ứng dụng. Chưa chạy được giao diện Electron hoặc đóng gói `.exe` trong môi trường này vì không có dependency Electron và môi trường Windows; cần build qua GitHub Actions và thử trên PC Windows với file TXT thật trước khi coi là đã hoàn tất.

## Ghi chú kỹ thuật

- Electron + HTML/CSS/JavaScript thuần; trích xuất HTML với Cheerio.
- `contextIsolation: true`, `nodeIntegration: false`, preload chỉ expose các IPC được cho phép.
- Electron 45.2.3 và electron-builder 26.18.0; Cheerio là dependency runtime.


