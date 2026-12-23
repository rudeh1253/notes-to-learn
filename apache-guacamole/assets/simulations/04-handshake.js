{
  const args = {
    title: "guacd가 인자 이름과 버전을 돌려줌",
    path: ["user-thread", "bridge", "java-socket"],
    signal: "args(VERSION_1_5_0, hostname, port, …)",
    transport: "자식 → Unix SOCK_STREAM → 부모 → Java TCP",
    detail: "guac_user_handle_connection()이 플러그인의 client->args를 보내고 flush합니다. Java는 받은 이름 순서에 맞춰 값을 만들고 양쪽이 지원하는 프로토콜 버전을 선택합니다.",
    source: "#connect-arguments"
  };
  const connect = {
    title: "브라우저 기능과 위치별 설정값 전송",
    path: ["java-socket", "bridge", "user-thread"],
    signal: "size · audio · video · image · connect(버전, 값…)",
    transport: "Java TCP → 부모 → Unix SOCK_STREAM → 자식",
    detail: "Java가 화면 크기와 지원 형식, 조건에 따라 시간대와 이름을 보냅니다. 마지막 connect의 값은 args의 이름과 위치가 대응합니다. 빈 값도 위치를 차지하며 __guac_user_handshake()는 connect까지 읽습니다.",
    source: "#connect-arguments"
  };
  const ready = {
    title: "guacd 연결 ID 회신",
    path: ["user-thread", "bridge", "java-socket"],
    signal: "ready($연결ID) → ConfiguredGuacamoleSocket.getConnectionID()",
    transport: "자식 → Unix SOCK_STREAM → 부모 → Java TCP",
    detail: "guacd는 ready를 flush하고 Java는 그 ID를 저장합니다. 1.6.0의 자식은 이 응답을 보낸 뒤 인자 개수를 검사하고 사용자 추가를 시도합니다.",
    source: "#connect-arguments"
  };

  window.guacamoleSimulation = {
    columns: [
      {
        title: "Java 웹앱",
        nodes: [
          { id: "java-socket", title: "ConfiguredGuacamoleSocket", detail: "select 보내기 · args와 ready 읽기" },
          { id: "java-tunnel", title: "GuacamoleTunnel", detail: "준비된 소켓을 감싸는 Java 터널" }
        ]
      },
      {
        title: "guacd 부모",
        nodes: [
          { id: "route", title: "라우팅 스레드", detail: "guacd_route_connection()" },
          { id: "proc-map", title: "프로세스 맵", detail: "guacd_proc_map_retrieve()" },
          { id: "control", title: "제어 소켓", detail: "SOCK_DGRAM · SCM_RIGHTS" },
          { id: "bridge", title: "I/O 중계 스레드", detail: "Java TCP ↔ Unix SOCK_STREAM" }
        ]
      },
      {
        title: "guacd 자식",
        nodes: [
          { id: "plugin", title: "RDP 플러그인", detail: "guac_client_init() · join_handler" },
          { id: "receiver", title: "FD 수신 루프", detail: "guacd_recv_fd() · guacd_proc_add_user()" },
          { id: "user-thread", title: "사용자 스레드", detail: "guac_user_handle_connection()" },
          { id: "freerdp", title: "FreeRDP 스레드", detail: "guac_rdp_client_thread() · freerdp_connect()" }
        ]
      },
      {
        title: "원격 호스트",
        nodes: [
          { id: "rdp-server", title: "RDP 서버", detail: "직접 연결 기본 TCP 3389" }
        ]
      }
    ],
    scenarios: [
      {
        title: "새 RDP 접속",
        steps: [
          {
            title: "첫 명령으로 RDP 프로토콜 선택",
            path: ["java-socket", "route"],
            signal: "6.select,3.rdp;",
            transport: "이미 연결된 Java → guacd TCP",
            detail: "ConfiguredGuacamoleSocket 생성자가 select를 쓰고 args를 기다립니다. guacd 부모는 guac_parser_expect()로 첫 명령을 읽고 인자가 하나인지 검사합니다.",
            source: "#handshake-sequence"
          },
          {
            title: "자식 프로세스에서 RDP 플러그인 초기화",
            path: ["route", "plugin"],
            signal: "guacd_create_proc() → fork() → guac_client_load_plugin()",
            transport: "guacd 부모 → 자식 프로세스 생성",
            detail: "부모는 제어 소켓 쌍과 구아카몰리 클라이언트 상태를 준비합니다. 자식은 dlopen()으로 RDP 라이브러리를 열고 dlsym()으로 찾은 guac_client_init()을 호출해 인자 목록과 사용자 추가 핸들러를 등록합니다.",
            source: "#route-and-fork"
          },
          {
            title: "사용자 데이터 소켓의 FD 전달",
            path: ["route", "control", "receiver", "user-thread"],
            signal: "guacd_add_user() → sendmsg(SCM_RIGHTS) → guacd_recv_fd()",
            transport: "Unix SOCK_DGRAM으로 FD 전달 · 데이터에는 별도 SOCK_STREAM 사용",
            detail: "부모가 사용자용 SOCK_STREAM 소켓 쌍의 한쪽 FD를 제어 소켓으로 넘깁니다. 자식은 그 FD를 감싼 guac_user와 사용자 스레드를 만들고 첫 사용자를 owner로 지정합니다.",
            source: "#fd-bridge"
          },
          args,
          connect,
          ready,
          {
            title: "Java에서 터널 조립 경로로 복귀",
            path: ["java-socket", "java-tunnel"],
            signal: "ConfiguredGuacamoleSocket 생성 완료 → 터널 생성",
            transport: "Java JVM 내부 호출 반환",
            detail: "Java는 ready까지 읽은 소켓을 반환해 GuacamoleTunnel을 조립할 수 있습니다. guacd 연결 ID와 Java 터널 UUID는 각각 다른 단계에서 사용됩니다. Java 터널 조립과 자식의 RDP 접속은 병행될 수 있습니다.",
            source: "#handshake-sequence"
          },
          {
            title: "owner 사용자에게 RDP 스레드 할당",
            path: ["user-thread", "plugin", "freerdp"],
            signal: "guac_client_add_user() → guac_rdp_user_join_handler() → pthread_create()",
            transport: "guacd 자식 내부의 플러그인 호출",
            detail: "사용자 추가 핸들러가 위치 기반 인자를 guac_rdp_settings로 변환합니다. 첫 사용자는 owner이므로 그 설정을 클라이언트에 보관하고 RDP 스레드를 시작합니다.",
            source: "#remote-rdp"
          },
          {
            title: "FreeRDP가 원격 서버에 별도 연결",
            path: ["freerdp", "rdp-server"],
            signal: "guac_rdp_handle_connection() → freerdp_connect()",
            transport: "guacd 자식 → 원격 서버 TCP와 RDP 협상",
            detail: "PreConnect에서 호스트와 포트를 FreeRDP에 적용합니다. 직접 RDP 연결은 guacd가 출발지이며 기본 목적지 포트는 3389입니다. Java의 ready만으로는 이 연결 성공 여부를 알 수 없습니다.",
            source: "#remote-rdp"
          },
          {
            title: "연결된 RDP 인스턴스로 처리 시작",
            path: ["rdp-server", "freerdp"],
            signal: "RDP 접속 성립 → rdp_client->rdp_inst",
            transport: "guacd ↔ 원격 호스트 RDP",
            detail: "연결이 성공하면 플러그인이 FreeRDP 인스턴스를 보관하고 렌더링 스레드와 RDP 처리 루프를 시작합니다. 이후 화면 데이터는 Guacamole 명령으로 변환됩니다.",
            source: "#remote-rdp"
          }
        ]
      },
      {
        title: "기존 RDP 접속에 합류",
        steps: [
          {
            title: "프로토콜 이름 대신 연결 ID 전송",
            path: ["java-socket", "route"],
            signal: "select($연결ID)",
            transport: "합류 사용자의 별도 Java → guacd TCP",
            detail: "웹앱이 공유 접속의 기존 guacd 연결 ID를 설정에 넣습니다. ConfiguredGuacamoleSocket이 그 값을 select의 인자로 보냅니다.",
            source: "#connect-arguments"
          },
          {
            title: "프로세스 맵에서 기존 자식 조회",
            path: ["route", "proc-map"],
            signal: "guacd_proc_map_retrieve($연결ID) → 기존 guacd_proc",
            transport: "guacd 부모 내부 조회",
            detail: "부모는 $ 접두사를 가진 값을 이미 열린 연결의 식별자로 해석합니다. 조회에 성공하면 해당 자식이 이 사용자도 맡습니다.",
            source: "#route-and-fork"
          },
          {
            title: "같은 자식에 신규 사용자 FD 전달",
            path: ["route", "control", "receiver", "user-thread"],
            signal: "guacd_add_user() → SCM_RIGHTS → guacd_proc_add_user()",
            transport: "Unix 제어 소켓과 새 사용자용 데이터 소켓",
            detail: "자식 프로세스는 재사용하고 합류 사용자에게 별도의 스트림 소켓과 사용자 스레드를 만듭니다. 새 사용자의 owner 값은 거짓입니다.",
            source: "#fd-bridge"
          },
          args,
          connect,
          ready,
          {
            title: "같은 원격 세션에 사용자 붙이기",
            path: ["user-thread", "plugin"],
            signal: "guac_client_add_user() → guac_rdp_user_join_handler()",
            transport: "기존 guacd 자식 내부",
            detail: "플러그인이 합류 사용자의 설정과 허용된 입력 핸들러를 준비합니다. 기존 FreeRDP 스레드와 원격 RDP 연결을 계속 사용합니다.",
            source: "#remote-rdp"
          }
        ]
      }
    ]
  };
}
