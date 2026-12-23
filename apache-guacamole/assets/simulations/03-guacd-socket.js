window.guacamoleSimulation = {
  columns: [
    {
      title: "Tomcat JVM",
      nodes: [
        { id: "connection", title: "ModeledConnection", detail: "connect() · ConnectionService" },
        { id: "tunnel-service", title: "터널 서비스", detail: "getUnconfiguredGuacamoleSocket()" },
        { id: "proxy-config", title: "GuacamoleProxyConfiguration", detail: "guacd 호스트 · 포트 · TLS" },
        { id: "java-socket", title: "GuacamoleSocket", detail: "InetGuacamoleSocket / SSLGuacamoleSocket" }
      ]
    },
    {
      title: "커널과 네트워크",
      nodes: [
        { id: "tomcat-tcp", title: "Tomcat TCP", detail: "출발지 임시 포트 · DNS 결과" },
        { id: "loopback", title: "Tomcat 루프백", detail: "컨테이너 자신의 localhost" },
        { id: "guacd-tcp", title: "guacd TCP", detail: "목적지 포트 · 기본 4822" }
      ]
    },
    {
      title: "guacd 부모 프로세스",
      nodes: [
        { id: "listener", title: "리스너", detail: "bind() · listen() · accept()" },
        { id: "connection-thread", title: "연결 스레드", detail: "guacd_connection_thread()" },
        { id: "router", title: "라우팅 함수", detail: "guacd_route_connection()" }
      ]
    }
  ],
  scenarios: [
    {
      title: "일반 TCP 연결",
      steps: [
        {
          title: "권한을 확인하고 접속을 준비",
          path: ["connection", "tunnel-service"],
          signal: "ModeledConnection.connect() → ConnectionService.connect()",
          transport: "Tomcat JVM 내부 호출",
          detail: "JDBC의 ConnectionService가 연결의 READ 권한을 확인합니다. 터널 서비스는 활동 기록을 만들고 접속 설정의 토큰을 치환한 뒤 소켓을 준비합니다.",
          source: "#jdbc-path"
        },
        {
          title: "guacd 주소와 소켓 종류 결정",
          path: ["tunnel-service", "proxy-config", "java-socket"],
          signal: "getGuacamoleProxyConfiguration() → ManagedInetGuacamoleSocket",
          transport: "Tomcat JVM 내부 호출",
          detail: "연결별 guacd 설정을 전역 기본값과 합칩니다. 암호화 방식이 NONE이면 관리형 일반 TCP 소켓을 만들고 상위 InetGuacamoleSocket 생성자가 실제 연결을 엽니다.",
          source: "#jdbc-path"
        },
        {
          title: "주소를 해석하고 TCP 연결 요청",
          path: ["java-socket", "tomcat-tcp"],
          signal: "InetAddress.getByName() → Socket.connect(address, 15000)",
          transport: "JVM → Tomcat 네임스페이스의 커널",
          detail: "호스트 이름을 먼저 해석합니다. Socket.connect()는 해석된 주소로 TCP 접속을 요청하고 최대 15초 동안 연결을 기다립니다. 이 제한은 이름 해석이 끝난 뒤 적용됩니다.",
          source: "#tcp-wire"
        },
        {
          title: "SYN 전송",
          path: ["tomcat-tcp", "guacd-tcp"],
          signal: "SYN · 임시 포트 → 4822",
          transport: "Tomcat → guacd TCP",
          detail: "Tomcat 커널이 출발지 포트를 할당하고 목적지로 SYN을 보냅니다. 같은 네임스페이스의 루프백이나 컨테이너 간 네트워크 등 실제 경로는 주소와 배포 구성에서 정해집니다.",
          source: "#tcp-wire"
        },
        {
          title: "SYN/ACK 응답",
          path: ["guacd-tcp", "tomcat-tcp"],
          signal: "SYN/ACK · 4822 → 임시 포트",
          transport: "guacd → Tomcat TCP",
          detail: "목적지에 리스너가 있으면 guacd 쪽 커널이 응답합니다. 리스너가 accept()하고 있는 동안 TCP 핸드셰이크는 커널에서 진행됩니다.",
          source: "#tcp-wire"
        },
        {
          title: "ACK로 연결 확립",
          path: ["tomcat-tcp", "guacd-tcp"],
          signal: "ACK · TCP ESTABLISHED",
          transport: "Tomcat → guacd TCP",
          detail: "Tomcat이 마지막 ACK를 보냅니다. 양쪽 애플리케이션은 이제 같은 연결의 바이트 스트림을 사용할 준비를 할 수 있습니다.",
          source: "#tcp-wire"
        },
        {
          title: "수락한 FD를 연결 스레드에 넘김",
          path: ["guacd-tcp", "listener", "connection-thread"],
          signal: "accept() → 설정 및 FD 전달 → pthread_create()",
          transport: "guacd 커널 → 부모 프로세스",
          detail: "accept()가 돌려준 FD는 이 연결 전용입니다. 주 루프가 TCP_NODELAY를 설정하고 FD와 프로세스 맵을 연결 스레드에 넘긴 뒤 다음 accept()로 돌아갑니다.",
          source: "#accept-loop"
        },
        {
          title: "Java가 명령용 입출력 스트림 준비",
          path: ["java-socket"],
          signal: "setSoTimeout(15000) → ReaderGuacamoleReader / WriterGuacamoleWriter",
          transport: "Tomcat JVM 내부 호출",
          detail: "연결 제한과 별도로 블로킹 읽기 제한을 설정하고, 입력과 출력을 UTF-8 Guacamole 명령 스트림으로 감쌉니다. 이 작업과 guacd 쪽 수락 처리는 병행될 수 있습니다.",
          source: "#tcp-wire"
        },
        {
          title: "guacd가 첫 명령을 기다림",
          path: ["connection-thread", "router"],
          signal: "guac_socket_open(fd) → guacd_route_connection()",
          transport: "guacd 부모 프로세스 내부 호출",
          detail: "연결 스레드가 기존 FD를 guac_socket으로 감쌉니다. Java의 ConfiguredGuacamoleSocket이 보낼 select는 다음 단원의 Guacamole 협상을 시작합니다.",
          source: "#accept-loop"
        }
      ]
    },
    {
      title: "guacd에 TLS 적용",
      steps: [
        {
          title: "설정에서 TLS 소켓 선택",
          path: ["tunnel-service", "proxy-config", "java-socket"],
          signal: "getEncryptionMethod() → ManagedSSLGuacamoleSocket",
          transport: "Tomcat JVM 내부 호출",
          detail: "관리형 SSLGuacamoleSocket이 JSSE의 SSLSocketFactory에서 소켓을 만듭니다. 이 설정은 Java와 guacd 사이의 TLS에 적용됩니다.",
          source: "#jdbc-path"
        },
        {
          title: "먼저 TCP 연결을 성립",
          path: ["java-socket", "tomcat-tcp", "guacd-tcp"],
          signal: "Socket.connect() · SYN → SYN/ACK ← ACK →",
          transport: "Tomcat ↔ guacd TCP",
          detail: "일반 소켓과 같은 TCP 연결 수립이 먼저 진행됩니다. 뒤이어 TLS 레코드가 이 연결 위에서 흐릅니다.",
          source: "#tcp-wire"
        },
        {
          title: "guacd가 TLS 컨텍스트로 소켓 수락",
          path: ["guacd-tcp", "listener", "connection-thread"],
          signal: "accept() → guac_socket_open_secure() → SSL_accept()",
          transport: "guacd 커널 → 부모 프로세스",
          detail: "guacd에 TLS 컨텍스트가 있으면 연결 스레드가 수락한 FD를 보안 소켓으로 감싸고 TLS 핸드셰이크를 기다립니다.",
          source: "#accept-loop"
        },
        {
          title: "첫 명령 I/O에서 TLS 핸드셰이크 수행",
          path: ["java-socket", "tomcat-tcp", "guacd-tcp", "connection-thread"],
          signal: "JSSE 핸드셰이크 ↔ SSL_accept()",
          transport: "동일한 TCP 위의 양방향 TLS",
          detail: "Java에서 Guacamole 명령을 쓰는 시점에 JSSE가 TLS 협상을 시작합니다. 양쪽 핸드셰이크가 완료되면 같은 연결에서 TLS 응용 데이터가 오갑니다.",
          source: "#tcp-wire"
        },
        {
          title: "TLS 스트림에서 Guacamole 명령 읽기",
          path: ["connection-thread", "router"],
          signal: "guacd_route_connection() → guac_parser_expect(..., \"select\")",
          transport: "guacd 부모 프로세스 내부 호출",
          detail: "라우팅 함수는 TLS 소켓에서 읽은 평문 Guacamole 명령을 파싱합니다. 외부 프록시가 사용하는 브라우저 WSS 설정은 별도의 구간에 적용됩니다.",
          source: "#accept-loop"
        }
      ]
    },
    {
      title: "컨테이너의 localhost 오류",
      steps: [
        {
          title: "전역 기본 호스트로 접속 시도",
          path: ["tunnel-service", "proxy-config", "java-socket"],
          signal: "guacd-hostname 미지정 → localhost:4822",
          transport: "Tomcat JVM 내부 호출",
          detail: "연결별 주소도 전역 주소도 지정되지 않으면 기본 호스트 localhost가 선택됩니다.",
          source: "#socket-objects"
        },
        {
          title: "SYN이 Tomcat 자신의 루프백으로 감",
          path: ["java-socket", "tomcat-tcp", "loopback"],
          signal: "SYN · localhost:4822",
          transport: "Tomcat 컨테이너의 네트워크 네임스페이스",
          detail: "Tomcat과 guacd가 다른 컨테이너에 있다면 서로의 루프백 주소 공간이 분리되어 있습니다. 이 SYN의 목적지는 Tomcat 자신의 루프백입니다.",
          source: "#tcp-observation"
        },
        {
          title: "리스너가 없어 연결 거절",
          path: ["loopback", "tomcat-tcp", "java-socket"],
          signal: "RST → ConnectException → GuacamoleServerException",
          transport: "Tomcat 루프백 → JVM",
          detail: "루프백의 4822 포트를 듣는 프로세스가 없는 상황입니다. 커널이 연결을 거절하므로 다른 컨테이너의 guacd에서는 accept()가 일어나지 않습니다.",
          source: "#tcp-observation"
        },
        {
          title: "설정과 리스너를 서로 다른 위치에서 확인",
          path: ["proxy-config"],
          signal: "GUACD_HOSTNAME · 공유 네트워크 · 실제 리슨 주소",
          transport: "배포 설정과 수신 지점의 대조",
          detail: "Tomcat에서 해석할 수 있는 guacd 서비스 이름과 목적지 포트를 확인합니다. guacd 컨테이너에서는 해당 네트워크 주소로 리스너가 열려 있는지 확인합니다.",
          source: "#tcp-observation"
        }
      ]
    }
  ]
};
