import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import '../services/api_service.dart';

class ChatScreen extends StatefulWidget {
  final int jobId;
  final int currentUserId;

  const ChatScreen({
    super.key,
    required this.jobId,
    required this.currentUserId,
  });

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  List messages = [];
  final TextEditingController controller = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  Timer? timer;

  @override
  void initState() {
    super.initState();
    fetchMessages();
    timer = Timer.periodic(const Duration(seconds: 2), (_) {
      fetchMessages();
    });
  }

  @override
  void dispose() {
    timer?.cancel();
    controller.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  bool _isFetching = false;
  bool _fetchAgain = false;

  Future<void> fetchMessages({bool afterSending = false}) async {
    // On a slow connection, don't pile up overlapping checks
    if (_isFetching) {
      _fetchAgain = _fetchAgain || afterSending;
      return;
    }
    _isFetching = true;

    try {
      // Ask only for new messages. Look back a little, because two messages
      // sent at the same moment can be saved out of order.
      final lastId = messages.isEmpty ? 0 : messages.last['id'] as int;
      final after = lastId > 20 ? lastId - 20 : 0;
      final res = await ApiService.client.get(
        Uri.parse("${ApiService.apiBase}/chat/${widget.jobId}?after=$after"),
      );
      if (mounted && res.statusCode == 200) {
        final known = messages.map((m) => m['id']).toSet();
        final added = (jsonDecode(res.body) as List)
            .where((m) => !known.contains(m['id']))
            .toList();
        if (added.isNotEmpty) {
          setState(() {
            messages = [...messages, ...added]
              ..sort((a, b) => (a['id'] as int).compareTo(b['id'] as int));
          });
          _scrollToEnd();
        }
      }
    } catch (_) {
      // Offline for a moment: the next check will catch up
    } finally {
      _isFetching = false;
    }

    if (_fetchAgain && mounted) {
      _fetchAgain = false;
      await fetchMessages();
    }
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 200),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> sendMessage() async {
    final content = controller.text.trim();
    if (content.isEmpty) return;

    controller.clear();

    var sent = false;
    try {
      final response = await ApiService.client.post(
        Uri.parse("${ApiService.apiBase}/chat/send"),
        headers: {"Content-Type": "application/json"},
        body: jsonEncode({"jobId": widget.jobId, "content": content}),
      );
      sent = response.statusCode == 200;
    } catch (_) {}

    if (!mounted) return;
    if (!sent) {
      // Give the text back so it isn't lost
      if (controller.text.isEmpty) controller.text = content;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text("Couldn't send message right now.")),
      );
      return;
    }

    fetchMessages(afterSending: true);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text("Chat")),
      body: Column(
        children: [
          Expanded(
            child: ListView.builder(
              controller: _scrollController,
              padding: const EdgeInsets.symmetric(vertical: 8),
              itemCount: messages.length,
              itemBuilder: (context, index) {
                final msg = messages[index];
                final isMe = msg['sender_id'] == widget.currentUserId;

                // ✅ Safe toString() instead of "as String"
                final rawTime = msg['sent_at'] ?? msg['created_at'];
                final timestamp = rawTime != null
                    ? DateTime.tryParse(rawTime.toString())?.toLocal()
                    : null;

                final timeStr = timestamp != null
                    ? "${timestamp.hour.toString().padLeft(2, '0')}:${timestamp.minute.toString().padLeft(2, '0')}"
                    : '';

                return Align(
                  alignment:
                      isMe ? Alignment.centerRight : Alignment.centerLeft,
                  child: Container(
                    margin: const EdgeInsets.symmetric(
                        horizontal: 8, vertical: 4),
                    padding: const EdgeInsets.symmetric(
                        horizontal: 10, vertical: 8),
                    decoration: BoxDecoration(
                      color: isMe ? Colors.blue : Colors.grey[300],
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Flexible(
                          child: Text(
                            msg['content'],
                            style: TextStyle(
                              color: isMe ? Colors.white : Colors.black,
                            ),
                          ),
                        ),
                        if (timeStr.isNotEmpty) ...[
                          const SizedBox(width: 6),
                          Text(
                            timeStr,
                            style: TextStyle(
                              fontSize: 10,
                              color: isMe
                                  ? Colors.white70
                                  : Colors.black45,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            decoration: const BoxDecoration(
              color: Colors.white,
              boxShadow: [
                BoxShadow(
                  color: Colors.black12,
                  blurRadius: 4,
                  offset: Offset(0, -1),
                )
              ],
            ),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: controller,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: InputDecoration(
                      hintText: "Type message",
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide.none,
                      ),
                      filled: true,
                      fillColor: Colors.grey[100],
                      contentPadding: const EdgeInsets.symmetric(
                          horizontal: 16, vertical: 10),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                CircleAvatar(
                  backgroundColor: Colors.blue,
                  child: IconButton(
                    icon: const Icon(Icons.send,
                        color: Colors.white, size: 18),
                    onPressed: sendMessage,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

}