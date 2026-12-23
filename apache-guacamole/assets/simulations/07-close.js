window.guacamoleSimulation = {
  columns: [
    {
      title: "브라우저",
      nodes: [
        { id: "client", title: "Guacamole.Client", detail: "disconnect() · stopKeepAlive()" },
        { id: "ws", title: "WebSocketTunnel", detail: "close_tunnel() · WebSocket.close()" }
      ]
    },
    {
      title: "Tomcat · 웹앱",
      nodes: [
        { id: "endpoint", title: "WebSocket 엔드포인트", detail: "onMessage() · onClose()" },
        { id: "reader", title: "Java 읽기 스레드", detail: "GuacamoleReader.read()" },
        { id: "session", title: "UserTunnel · GuacamoleSession", detail: "close() · removeTunnel()" },
        { id: "socket", title: "GuacamoleSocket", detail: "Java의 TCP 소켓 close()" }
      ]
    },
    {
      title: "guacd 부모 · 자식",
      nodes: [
        { id: "bridge", title: "부모 I/O 스레드", detail: "웹앱 TCP ↔ 사용자 Unix 소켓" },
        { id: "user", title: "guac_user 입력 스레드", detail: "guac_user_stop() · remove_user()" },
        { id: "process", title: "guacd 자식 프로세스", detail: "guacd_proc_stop() · RDP 정리" }
      ]
    },
    {
      title: "원격 호스트",
      nodes: [
        { id: "rdp", title: "RDP 접속", detail: "FreeRDP ↔ 원격 데스크톱" }
      ]
    }
  ],
  scenarios: [
    {
      title: "사용자가 명시적으로 종료",
      steps: [
        {
          title: "클라이언트가 종료 요청",
          path: ["client", "ws"],
          signal: 'disconnect() → stopKeepAlive() → sendMessage("disconnect")',
          transport: "브라우저의 JavaScript 호출",
          detail: "Client가 DISCONNECTING으로 전환하고 예약한 클라이언트 nop을 중지합니다. 터널을 닫기 전에 Guacamole disconnect 명령 전송을 시도합니다.",
          source: "#browser-close"
        },
        {
          title: "guacd가 종료 명령 처리",
          path: ["ws", "endpoint", "bridge", "user"],
          signal: "10.disconnect; → __guac_handle_disconnect()",
          transport: "WebSocket 텍스트 → Guacamole TCP → 사용자 Unix 스트림",
          detail: "전송된 명령이 먼저 도착하면 엔드포인트의 onMessage()와 부모 I/O 스레드를 거쳐 사용자 입력 핸들러가 guac_user_stop()을 호출합니다.",
          source: "#native-close"
        },
        {
          title: "WebSocket 종료",
          path: ["ws", "endpoint"],
          signal: "close_tunnel() → WebSocket.close() → onClose()",
          transport: "브라우저와 웹앱 사이의 WebSocket",
          detail: "터널이 수신 감시와 ping 타이머를 해제한 뒤 브라우저 WebSocket을 닫습니다. 컨테이너는 세션 종료를 엔드포인트에 전달합니다.",
          source: "#browser-close"
        },
        {
          title: "웹앱 터널과 소켓 정리",
          path: ["endpoint", "session", "socket"],
          signal: "UserTunnel.close() → removeTunnel(uuid) → socket.close()",
          transport: "Tomcat 내부 객체 호출 → TCP 소켓 종료",
          detail: "웹앱 세션에서 해당 UUID를 지우고 원래 터널의 소켓을 닫습니다. 가로챈 입출력 스트림도 정리합니다.",
          source: "#java-close"
        },
        {
          title: "사용자 연결 제거",
          path: ["socket", "bridge", "user"],
          signal: "전달 루프 종료 → guac_client_remove_user()",
          transport: "TCP와 Unix 스트림의 종료 → 자식 프로세스 안의 사용자 제거",
          detail: "종료 명령이나 스트림 종료로 사용자 입력 루프가 끝나면 guacd가 해당 사용자를 제거합니다. TCP 정리와 자식 사용자 정리는 각 스레드에서 진행됩니다.",
          source: "#native-close"
        },
        {
          title: "마지막 사용자라면 원격 연결 종료",
          path: ["user", "process", "rdp"],
          signal: "connected_users == 0 → guacd_proc_stop() → freerdp_disconnect()",
          transport: "guacd 자식 프로세스 정리 → 원격 RDP 연결 종료",
          detail: "마지막 사용자가 나간 경우 자식이 종료 루틴에 들어갑니다. 부모는 waitpid() 뒤에 해당 접속 ID를 프로세스 맵에서 제거합니다.",
          source: "#native-close"
        }
      ]
    },
    {
      title: "guacd 출력이 먼저 끊김",
      steps: [
        {
          title: "Java 읽기 루프가 종료 감지",
          path: ["bridge", "socket", "reader"],
          signal: "EOF 또는 읽기 예외 → GuacamoleReader.read() 종료",
          transport: "guacd → Java TCP 스트림",
          detail: "guacd가 데이터를 더 보내지 못하면 Java 읽기 스레드가 EOF, 연결 단절이나 읽기 타임아웃을 감지합니다. 정상 EOF와 예외는 서로 다른 종료 상태로 처리됩니다.",
          source: "#browser-close"
        },
        {
          title: "서버가 브라우저에 종료 상태 전달",
          path: ["reader", "endpoint", "ws"],
          signal: "closeConnection() → CloseReason → socket.onclose",
          transport: "Java 내부 호출 → WebSocket 종료",
          detail: "엔드포인트가 Guacamole 상태 코드를 종료 사유에 담아 WebSocket을 닫습니다. 브라우저는 전달된 상태를 우선 사용해 종료를 보고합니다.",
          source: "#browser-close"
        },
        {
          title: "onClose가 웹앱 자원 해제",
          path: ["endpoint", "session", "socket"],
          signal: "onClose() → tunnel.close() → removeTunnel(uuid)",
          transport: "Tomcat 내부의 세션 맵과 기저 소켓",
          detail: "업스트림이 먼저 끊겼어도 엔드포인트의 onClose()가 터널 등록과 Java 소켓을 정리합니다.",
          source: "#java-close"
        }
      ]
    },
    {
      title: "공유 중인 사용자만 나감",
      steps: [
        {
          title: "한 브라우저의 WebSocket 종료",
          path: ["ws", "endpoint", "session", "socket"],
          signal: "onClose() → 해당 UUID만 제거",
          transport: "WebSocket → 해당 사용자의 Java 터널과 TCP 소켓",
          detail: "떠나는 사용자의 웹앱 터널 수명만 끝납니다. 공유 접속의 다른 브라우저는 각각 자신의 터널을 가지고 있습니다.",
          source: "#java-close"
        },
        {
          title: "guacd가 남은 사용자 수 확인",
          path: ["socket", "bridge", "user", "process"],
          signal: "guac_client_remove_user() → connected_users > 0",
          transport: "개별 guacd 사용자 스트림 종료 → 공유 guac_client 상태",
          detail: "공유 연결에서 이 사용자만 제거합니다. 남은 사용자가 있으므로 마지막 사용자 정리 경로가 실행되지 않습니다.",
          source: "#native-close"
        },
        {
          title: "공유 RDP 접속 유지",
          path: ["process", "rdp"],
          signal: "기존 RDP 접속에서 나머지 사용자 I/O 계속",
          transport: "열려 있는 원격 RDP 연결",
          detail: "RDP 플러그인은 기존 원격 접속을 유지하고 남은 사용자의 화면과 입력을 계속 처리합니다.",
          source: "#observe-close"
        }
      ]
    }
  ]
};
