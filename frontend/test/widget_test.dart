import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:helpr/main.dart';
import 'package:helpr/screens/chat_screen.dart';
import 'package:helpr/screens/requester_dashboard.dart';
import 'package:helpr/screens/worker_dashboard.dart';
import 'package:helpr/services/api_service.dart';
import 'package:helpr/services/auth_client.dart';
import 'package:helpr/services/session.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  GoogleFonts.config.allowRuntimeFetching = false;

  late List<http.Request> requests;

  void serverReplies(int status, Object body) {
    ApiService.client = AuthClient(
      MockClient((request) async {
        requests.add(request);
        return http.Response(jsonEncode(body), status);
      }),
    );
  }

  setUp(() async {
    requests = [];
    FlutterSecureStorage.setMockInitialValues({});
    await Session.load();
  });

  test('login is remembered after a restart and cleared on logout', () async {
    await Session.save(token: 'abc', userId: 7, role: 'worker');
    await Session.load();
    expect(Session.userId, 7);
    expect(Session.homeRoute, '/workerDashboard');

    await Session.logout();
    await Session.load();
    expect(Session.isLoggedIn, isFalse);
    expect(Session.homeRoute, '/login');
  });

  test('requests carry the login token', () async {
    serverReplies(200, []);
    await Session.save(token: 'abc', userId: 7, role: 'requester');
    await ApiService.getRequesterBids(7);
    expect(requests.single.headers['Authorization'], 'Bearer abc');
  });

  test('an expired token logs the user out', () async {
    serverReplies(401, {'message': 'Please log in again'});
    await Session.save(token: 'old', userId: 7, role: 'requester');
    await expectLater(
      ApiService.getRequesterBids(7),
      throwsA(
        isA<ApiException>().having(
          (e) => e.message,
          'message',
          'Please log in again',
        ),
      ),
    );
    expect(Session.isLoggedIn, isFalse);
  });

  test('worker reviews say which job they are for', () async {
    serverReplies(200, {'message': 'ok'});
    await ApiService.submitReview(
      reviewerId: 1,
      revieweeId: 2,
      rating: 4,
      comment: '',
      jobId: 9,
    );
    expect(jsonDecode(requests.single.body)['job_id'], 9);
  });

  test('photos are downloaded once, and again after logging out', () async {
    ApiService.client = AuthClient(
      MockClient((request) async {
        requests.add(request);
        return http.Response.bytes([1, 2, 3], 200);
      }),
    );
    expect(await ApiService.getProfilePicture(5), [1, 2, 3]);
    await ApiService.getProfilePicture(5);
    expect(requests, hasLength(1));

    await Session.logout();
    await ApiService.getProfilePicture(5);
    expect(requests, hasLength(2));
  });

  testWidgets('chat asks only for new messages and never repeats one', (
    tester,
  ) async {
    Map<String, dynamic> message(int id) => {
      'id': id,
      'sender_id': 1,
      'content': 'message $id',
      'sent_at': null,
    };
    final replies = [
      [message(100)],
      [message(100), message(102)],
      [message(100), message(101), message(102)],
    ];
    ApiService.client = MockClient((request) async {
      final index = requests.length;
      requests.add(request);
      return http.Response(jsonEncode(replies[index]), 200);
    });

    await tester.pumpWidget(
      const MaterialApp(home: ChatScreen(jobId: 1, currentUserId: 1)),
    );
    await tester.pump(const Duration(seconds: 2));
    await tester.pump(const Duration(seconds: 2));
    await tester.pump(const Duration(seconds: 1));

    expect(requests.map((r) => r.url.queryParameters['after']), [
      '0',
      '80',
      '82',
    ]);
    final shown = tester
        .widgetList<Text>(find.textContaining('message '))
        .map((t) => t.data);
    expect(shown, ['message 100', 'message 101', 'message 102']);
    await tester.pumpWidget(const SizedBox());
  });

  for (final (name, dashboard, count) in [
    ('worker', const WorkerDashboard(userId: 7), 4),
    ('requester', const RequesterDashboard(userId: 7), 3),
  ]) {
    testWidgets('$name dashboard loads everything at once', (tester) async {
      ApiService.client = MockClient((request) async {
        requests.add(request);
        await Future.delayed(const Duration(seconds: 1));
        final isProfile =
            request.url.path.endsWith('/profile') ||
            request.url.path.contains('/profile/user/');
        return http.Response(
          jsonEncode(isProfile ? {'full_name': 'Test Person'} : []),
          200,
        );
      });

      await tester.pumpWidget(MaterialApp(home: dashboard));
      expect(requests, hasLength(count));
      await tester.pump(const Duration(seconds: 1));
      await tester.pump();
      expect(find.byType(CircularProgressIndicator), findsNothing);
      expect(find.textContaining('Test Person'), findsWidgets);
    });
  }

  testWidgets('opens on the login screen when logged out', (tester) async {
    serverReplies(200, {});
    await tester.pumpWidget(const MyApp());
    await tester.pump(const Duration(seconds: 3));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Welcome Back'), findsOneWidget);
  });
}
