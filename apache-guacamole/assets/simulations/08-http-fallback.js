window.guacamoleSimulation = {
  columns: [
    {
      title: "브라우저 클라이언트",
      nodes: [
        { id: "chain", title: "ChainedTunnel", detail: "attach() · failTunnel() · commit_tunnel()" },
        { id: "ws", title: "WebSocketTunnel", detail: "첫 번째 전송 후보" },
        { id: "http", title: "HTTPTunnel", detail: "XHR · read 응답 파서 · 쓰기 큐" }
      ]
    },
    {
      title: "네트워크 경계",
      nodes: [
        { id: "proxy", title: "리버스 프록시", detail: "HTTP 업스트림 전달 · 선택 배치" }
      ]
    },
    {
      title: "Tomcat · Java 서블릿",
      nodes: [
        { id: "servlet", title: "GuacamoleHTTPTunnelServlet", detail: "handleTunnelRequest() · doRead() · doWrite()" },
        { id: "service", title: "TunnelRequestService", detail: "doConnect()에서 인증된 접속 요청" },
        { id: "map", title: "HTTP 터널 맵", detail: "터널 세션 토큰 → Java GuacamoleTunnel" }
      ]
    },
    {
      title: "기저 연결",
      nodes: [
        { id: "tunnel", title: "GuacamoleTunnel", detail: "공유 reader / writer 락 · TCP 소켓" },
        { id: "guacd", title: "guacd", detail: "Guacamole 명령 입력과 출력" }
      ]
    }
  ],
  scenarios: [
    {
      title: "업그레이드 실패 후 HTTP 터널 생성",
      steps: [
        {
          title: "WebSocket 후보를 먼저 시도",
          path: ["chain", "ws", "proxy"],
          signal: "attach(WebSocketTunnel) → GET /websocket-tunnel",
          transport: "브라우저 JS → HTTP 업그레이드 요청",
          detail: "ChainedTunnel이 접속 문자열을 저장하고 WebSocket 후보를 붙입니다. 이 시나리오에서는 프록시 경로에서 업그레이드가 성립하지 않습니다.",
          source: "#fallback-decision"
        },
        {
          title: "확정 전 실패를 HTTP로 넘김",
          path: ["ws", "chain", "http"],
          signal: "onerror / CLOSED → failTunnel(status) → attach(HTTPTunnel)",
          transport: "브라우저의 터널 상태 콜백",
          detail: "현재 터널이 확정되기 전의 실패이며 UPSTREAM_TIMEOUT 조건에 해당하지 않는다고 가정합니다. 남은 HTTP 후보가 같은 접속 문자열을 받습니다.",
          source: "#fallback-decision"
        },
        {
          title: "HTTP connect 요청",
          path: ["http", "proxy", "servlet", "service"],
          signal: "POST /tunnel?connect → doConnect() → createTunnel()",
          transport: "XHR 폼 본문 → HTTP 프록시 → Tomcat 서블릿",
          detail: "웹앱이 HTTPTunnelRequest를 만들고 공통 서비스에서 로그인 토큰, 접속 정보, 권한을 확인합니다.",
          source: "#http-session"
        },
        {
          title: "이 HTTP 터널의 guacd 소켓 생성",
          path: ["service", "tunnel", "guacd"],
          signal: "Connectable.connect() → TCP → Guacamole 핸드셰이크",
          transport: "웹앱의 별도 guacd TCP 연결",
          detail: "접속 객체가 이 터널의 기저 소켓을 엽니다. 같은 애플리케이션 서비스가 WebSocket 경로에서도 사용됩니다.",
          source: "#http-session"
        },
        {
          title: "후속 요청용 토큰 등록",
          path: ["tunnel", "servlet", "map"],
          signal: "registerTunnel(tunnelSessionToken, tunnel)",
          transport: "Tomcat JVM 내부의 터널 맵",
          detail: "서블릿이 새 임의 토큰을 해당 터널 객체에 매핑합니다. 곧 도착할 읽기와 쓰기 요청은 이 토큰을 조회 키로 사용합니다.",
          source: "#http-session"
        },
        {
          title: "응답 수신 후 HTTP 후보 확정",
          path: ["servlet", "proxy", "http", "chain"],
          signal: "200 · UUID 본문 · Guacamole-Tunnel-Token 헤더",
          transport: "HTTP 응답 → 브라우저 상태 전환",
          detail: "HTTPTunnel이 UUID와 토큰을 저장한 뒤 OPEN을 알립니다. ChainedTunnel은 이 전송 방식을 확정하고 이후 상태를 호출자에게 전달합니다.",
          source: "#fallback-decision"
        }
      ]
    },
    {
      title: "열린 HTTP 터널에서 읽기·쓰기",
      steps: [
        {
          title: "첫 읽기 요청으로 기존 터널 조회",
          path: ["http", "proxy", "servlet", "map"],
          signal: "GET /tunnel?read:UUID:0 · Guacamole-Tunnel-Token",
          transport: "브라우저 XHR → 같은 웹앱 인스턴스",
          detail: "doRead()는 헤더의 토큰으로 기존 터널을 찾아 reader 락을 얻습니다. 맵과 소켓이 그 인스턴스에 있어서 후속 요청의 라우팅에 영향을 받습니다.",
          source: "#http-session"
        },
        {
          title: "화면 명령을 읽기 응답으로 흘려보냄",
          path: ["guacd", "tunnel", "servlet", "proxy", "http"],
          signal: "reader.read() → UTF-8 응답 → Parser.receive()",
          transport: "Guacamole TCP → 스트리밍 HTTP 응답",
          detail: "다음 데이터를 기다리기 전에 웹앱이 버퍼를 flush할 수 있습니다. 프록시에서 응답을 모아 두면 브라우저가 명령을 늦게 읽습니다.",
          source: "#http-network"
        },
        {
          title: "다음 읽기 요청이 같은 reader를 기다림",
          path: ["http", "proxy", "servlet", "tunnel"],
          signal: "GET /tunnel?read:UUID:1 → acquireReader()",
          transport: "별도의 HTTP 요청 → 기존 Java 터널의 reader 락",
          detail: "현재 응답이 진행되는 동안 브라우저가 다음 읽기를 준비할 수 있습니다. 새 서블릿 스레드는 같은 reader에 대한 독점 접근을 기다립니다.",
          source: "#http-streaming"
        },
        {
          title: "마커로 스트리밍 응답을 인계",
          path: ["tunnel", "servlet", "proxy", "http"],
          signal: "hasQueuedReaderThreads() → 0.; → releaseReader()",
          transport: "이전 HTTP 응답 종료 → 다음 읽기 응답 처리",
          detail: "기존 읽기 루프가 대기 중인 reader를 확인해 응답 경계 마커를 보냅니다. 브라우저가 마커를 처리하면 다음 응답으로 넘어갑니다.",
          source: "#http-streaming"
        },
        {
          title: "쓰기 POST를 같은 guacd 소켓으로 전달",
          path: ["http", "proxy", "servlet", "tunnel", "guacd"],
          signal: "POST /tunnel?write:UUID → doWrite() → acquireWriter()",
          transport: "HTTP 요청 본문 → 기존 Guacamole TCP",
          detail: "쓰기 요청은 별도의 writer 락으로 입력 명령을 보냅니다. 화면을 받는 읽기 요청과 병행하지만 같은 터널이 유지됩니다.",
          source: "#http-streaming"
        }
      ]
    }
  ]
};
